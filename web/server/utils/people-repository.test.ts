import type { H3Event } from 'h3'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ClaimableRole,
  ClaimKind,
  ClaimOutcome,
  PersonStatus,
  RejectReason,
} from '~/features/people/types'
import {
  approveClaim,
  cancelMyClaim,
  listPeople,
  loadClaimAvailability,
  joinCodeStatus,
  listPendingClaims,
  loadClaimSettings,
  reinstatePerson,
  rejectClaim,
  retirePerson,
  rotateJoinCode,
  setClaimLimits,
  setClaimSwitches,
  submitClaim,
} from './people-repository'

// The calls to the database's functions of people and claims: what is sent (the caller's own token, the names of
// the arguments), what is read back, and how a refusal reaches the person — in the database's words for an
// approver, in one wording per status for a phone that claims.

vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const fetcher = vi.fn()
const event = { context: { accessToken: 'user-token' } } as unknown as H3Event

function failure(status: number, data: unknown): FetchError {
  const error = new FetchError(`[POST] "https://supabase.test/rest/v1/rpc/x": ${status} Error`)
  error.response = { status } as Response
  error.data = data
  return error
}

async function refusalOf(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, data: err.data as unknown }
  }
  throw new Error('it did not refuse')
}

const CLAIM: Parameters<typeof submitClaim>[1] = {
  cedulaDigest: 'a'.repeat(64),
  cedulaLast4: '7890',
  name: 'Ana Pérez',
  company: 'Solé',
  role: ClaimableRole.STOREKEEPER,
  consentVersion: '2026-12-03',
  code: 'ABC234',
}

beforeEach(() => {
  fetcher.mockReset()
  vi.stubGlobal('$fetch', fetcher)
})

describe('submitClaim', () => {
  it("sends the digest and the claim with the account's own token, and nothing of the cédula", async () => {
    fetcher.mockResolvedValue('recibido')

    expect(await submitClaim(event, CLAIM)).toBe(ClaimOutcome.RECEIVED)

    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/claim_account',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
        body: {
          p_cedula_hmac: 'a'.repeat(64),
          p_last4: '7890',
          p_name: 'Ana Pérez',
          p_company: 'Solé',
          p_consent_version: '2026-12-03',
          p_requested_role: 'almacenista',
          p_solarverso_id: null,
          p_code: 'ABC234',
        },
      }),
    )
  })

  it("sends the place's id when that is what the phone has", async () => {
    fetcher.mockResolvedValue('recibido')

    await submitClaim(event, { ...CLAIM, code: undefined, solarversoId: 540054 })

    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      body: { p_solarverso_id: 540054, p_code: null },
    })
  })

  it.each(Object.values(ClaimOutcome))('reads the outcome %s', async (outcome) => {
    fetcher.mockResolvedValue(outcome)

    expect(await submitClaim(event, CLAIM)).toBe(outcome)
  })

  it('refuses an outcome it does not know instead of calling it a success', async () => {
    fetcher.mockResolvedValue('aprobada')

    await expect(submitClaim(event, CLAIM)).rejects.toThrow()
  })

  it('says one thing for everything the database refuses about the shape of a claim', async () => {
    const wordings = new Set<string>()
    for (const message of [
      'La solicitud está incompleta.',
      'Ya estás en esa obra.',
      'Falta la obra: el lugar o el código.',
    ]) {
      fetcher.mockRejectedValueOnce(failure(400, { code: '22023', message }))

      const { status, data } = await refusalOf(() => submitClaim(event, CLAIM))

      expect(status).toBe(400)
      wordings.add(JSON.stringify(data))
    }
    expect(wordings.size).toBe(1)
  })

  it('refuses an account that already has a role with a 403 of one wording', async () => {
    fetcher.mockRejectedValue(
      failure(403, { code: '42501', message: 'Esta cuenta ya tiene un rol.' }),
    )

    const { status, data } = await refusalOf(() => submitClaim(event, CLAIM))

    expect(status).toBe(403)
    expect(data).toEqual({ status: 'FORBIDDEN', message: 'Esta cuenta no puede pedir acceso.' })
  })

  it('an outage is a server error to try again, not a refusal of the claim', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'down' }))

    expect((await refusalOf(() => submitClaim(event, CLAIM))).status).toBe(500)
  })
})

const CARD = {
  id: '4f9f1d0e-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  claimed_name: 'Pedro Ríos',
  name_differs: false,
  cedula_last4: '7890',
  company: 'Solé',
  project_id: '10000000-0000-4000-8000-000000000001',
  project_code: '0054',
  project_name: 'Magangué',
  requested_role: 'almacenista',
  effective_role: 'almacenista',
  kind: 'nuevo',
  cedula_linked: false,
  person_orphaned: false,
  duplicate_pending: true,
  held_for_office: false,
  can_decide: true,
  cannot_decide_reason: null,
  created_at: '2026-12-03T10:00:00.000Z',
  total: 7,
}

describe('listPendingClaims', () => {
  it('passes on why a card cannot be decided, in the database’s words', async () => {
    const reason = 'Esa persona ya está registrada. Lo resuelve la oficina.'
    fetcher.mockResolvedValue([{ ...CARD, can_decide: false, cannot_decide_reason: reason }])

    const page = await listPendingClaims(event, 1)

    expect(page.items[0]).toMatchObject({ canDecide: false, cannotDecideReason: reason })
  })

  it("asks for one row more than a page, at the page's offset", async () => {
    fetcher.mockResolvedValue([])

    await listPendingClaims(event, 3)

    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/pending_claims',
      expect.objectContaining({ body: { p_limit: 51, p_offset: 100 } }),
    )
  })

  it('gives the card the database gives and nothing else', async () => {
    fetcher.mockResolvedValue([{ ...CARD, cedula_hmac: 'leaked', extra: 1 }])

    const page = await listPendingClaims(event, 1)

    expect(page).toEqual({
      hasMore: false,
      total: 7,
      items: [
        {
          id: CARD.id,
          claimedName: 'Pedro Ríos',
          nameDiffers: false,
          cedulaLast4: '7890',
          company: 'Solé',
          project: { id: CARD.project_id, code: '0054', name: 'Magangué' },
          requestedRole: ClaimableRole.STOREKEEPER,
          effectiveRole: ClaimableRole.STOREKEEPER,
          kind: ClaimKind.NEW,
          cedulaLinked: false,
          personOrphaned: false,
          duplicatePending: true,
          heldForOffice: false,
          canDecide: true,
          cannotDecideReason: null,
          createdAt: '2026-12-03T10:00:00.000Z',
        },
      ],
    })
    expect(JSON.stringify(page)).not.toContain('leaked')
  })

  it('says there is more when the extra row comes, and does not show it', async () => {
    fetcher.mockResolvedValue(Array.from({ length: 51 }, (_, i) => ({ ...CARD, id: `claim-${i}` })))

    const page = await listPendingClaims(event, 1)

    expect(page.hasMore).toBe(true)
    expect(page.items).toHaveLength(50)
  })

  it('has no total on a page past the end', async () => {
    fetcher.mockResolvedValue([])

    expect((await listPendingClaims(event, 9)).total).toBe(0)
  })

  it('refuses a card that is not what the database promises', async () => {
    fetcher.mockResolvedValue([{ ...CARD, effective_role: 'admin' }])

    await expect(listPendingClaims(event, 1)).rejects.toThrow()
  })
})

describe("the approvers' functions", () => {
  it('send the names of their arguments', async () => {
    fetcher.mockResolvedValue(null)

    await approveClaim(event, CARD.id, ClaimableRole.SAFETY_OFFICER)
    await rejectClaim(event, CARD.id, RejectReason.NOT_KNOWN)
    await cancelMyClaim(event)
    await retirePerson(event, 'person-1')
    await reinstatePerson(event, 'person-2')

    const sent = fetcher.mock.calls.map(([path, options]) => [
      path,
      (options as { body: unknown }).body,
    ])
    expect(sent).toEqual([
      ['/rest/v1/rpc/approve_claim', { p_claim_id: CARD.id, p_role: 'sst' }],
      ['/rest/v1/rpc/reject_claim', { p_claim_id: CARD.id, p_reason: 'no_lo_conozco' }],
      ['/rest/v1/rpc/cancel_my_claim', {}],
      ['/rest/v1/rpc/retire_person', { p_person_id: 'person-1' }],
      ['/rest/v1/rpc/reinstate_person', { p_person_id: 'person-2' }],
    ])
  })

  it.each([
    ['42501', 403, 'FORBIDDEN'],
    ['22023', 400, 'BAD_REQUEST'],
    ['54000', 429, 'CONFLICT'],
    ['55000', 500, 'SERVER_ERROR'],
  ])(
    'puts a refusal %s in the words the database wrote, with status %i',
    async (code, status, kind) => {
      fetcher.mockRejectedValue(failure(400, { code, message: 'Lo dice la base.' }))

      expect(
        await refusalOf(() => approveClaim(event, CARD.id, ClaimableRole.STOREKEEPER)),
      ).toEqual({
        status,
        data: { status: kind, message: 'Lo dice la base.' },
      })
    },
  )

  it("does not put anything else in the approver's mouth: an outage is the transport's generic answer", async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'relation "people" does not exist' }))

    const { data } = await refusalOf(() => rejectClaim(event, CARD.id, RejectReason.WRONG_DATA))

    expect(JSON.stringify(data)).not.toContain('people')
  })
})

describe('loadClaimAvailability', () => {
  it('asks as a visitor, with the public key, and reads the two booleans', async () => {
    fetcher.mockResolvedValue([{ claims_open: true, consent_published: false, extra: 1 }])

    expect(await loadClaimAvailability(event)).toEqual({ claimsOpen: true, consentPublished: false })
    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/claim_availability',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer publishable-test-key' }),
      }),
    )
  })

  it('says closed and unpublished when the database does not have the function yet', async () => {
    fetcher.mockRejectedValue(failure(404, { code: 'PGRST202', message: 'Could not find the function' }))

    expect(await loadClaimAvailability(event)).toEqual({ claimsOpen: false, consentPublished: false })
  })

  it('fails on an outage or an answer it does not know, and never says open for it', async () => {
    fetcher.mockRejectedValueOnce(failure(500, { message: 'down' }))
    await expect(loadClaimAvailability(event)).rejects.toThrow()
    fetcher.mockResolvedValueOnce([{ claims_open: 'sí' }])
    await expect(loadClaimAvailability(event)).rejects.toThrow()
  })
})

const PERSON_ROW = {
  id: '00000000-0000-4000-8000-00000000000a',
  full_name: 'Nora Almacén',
  cedula_last4: '0001',
  company: 'Solé',
  role: 'almacenista',
  status: 'activo',
  project_id: '10000000-0000-4000-8000-000000000001',
  project_code: '0054',
  project_name: 'Magangué',
  since: '2026-12-03T10:00:00.000Z',
  can_retire: true,
}

describe('listPeople', () => {
  it('asks for a page and one row more, and gives the card of each person with no digest', async () => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, cedula_hmac: 'leaked' }])

    const page = await listPeople(event, 2)

    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: { p_limit: 51, p_offset: 50 } })
    expect(page).toEqual({
      hasMore: false,
      items: [
        {
          id: PERSON_ROW.id,
          name: 'Nora Almacén',
          cedulaLast4: '0001',
          company: 'Solé',
          role: ClaimableRole.STOREKEEPER,
          status: PersonStatus.ACTIVE,
          project: { id: PERSON_ROW.project_id, code: '0054', name: 'Magangué' },
          since: '2026-12-03T10:00:00.000Z',
          canRetire: true,
        },
      ],
    })
    expect(JSON.stringify(page)).not.toContain('leaked')
  })

  it('a person with no project has none, and an extra row says there is more', async () => {
    fetcher.mockResolvedValue([
      { ...PERSON_ROW, project_id: null, project_code: null, project_name: null, status: 'retirado' },
      ...Array.from({ length: 50 }, () => PERSON_ROW),
    ])

    const page = await listPeople(event, 1)

    expect(page.items[0]).toMatchObject({ project: null, status: PersonStatus.RETIRED })
    expect(page.hasMore).toBe(true)
    expect(page.items).toHaveLength(50)
  })

  it('refuses a card that is not what the database promises', async () => {
    fetcher.mockResolvedValue([{ ...PERSON_ROW, role: 'admin' }])

    await expect(listPeople(event, 1)).rejects.toThrow()
  })
})

describe('join codes', () => {
  it("rotates the caller's own project when none is named and gives the code back", async () => {
    fetcher.mockResolvedValue('K7M2QX')

    expect(await rotateJoinCode(event)).toBe('K7M2QX')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: { p_project_id: null } })
  })

  it('rotates the project the office names', async () => {
    fetcher.mockResolvedValue('K7M2QX')

    await rotateJoinCode(event, CARD.project_id)

    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ body: { p_project_id: CARD.project_id } })
  })

  it('says when the code was put, or that there is none', async () => {
    fetcher.mockResolvedValueOnce('2026-12-03T10:00:00.000Z')
    expect(await joinCodeStatus(event)).toBe('2026-12-03T10:00:00.000Z')
    fetcher.mockResolvedValueOnce(null)
    expect(await joinCodeStatus(event)).toBeNull()
  })
})

describe('the settings and the limits', () => {
  const ROW = {
    claims_open: false,
    claim_requires_code: true,
    approver_window: 25,
    max_pending_per_project: 100,
    max_claims_per_project_day: 40,
    max_claims_per_account_day: 5,
    max_claims_per_digest_account_day: 3,
    pending_days: 14,
    retention_days: 30,
  }

  const RANGES = [
    ['approver_window', 5, 100],
    ['max_pending_per_project', 10, 1000],
    ['max_claims_per_project_day', 10, 500],
    ['max_claims_per_account_day', 1, 10],
    ['max_claims_per_digest_account_day', 1, 10],
    ['pending_days', 3, 60],
    ['retention_days', 7, 365],
  ].map(([limit_name, min_value, max_value]) => ({ limit_name, min_value, max_value }))

  function answering(log: unknown[] = []) {
    fetcher.mockImplementation(async (path: string) => {
      if (path === '/rest/v1/claim_settings') return [ROW]
      if (path === '/rest/v1/claim_settings_log') return log
      if (path === '/rest/v1/rpc/claim_limit_ranges') return RANGES
      throw new Error(`unexpected ${path}`)
    })
  }

  it('reads the switches, the limits, their bounds and who changed them last', async () => {
    answering([{ changed_by_name: 'Darío Admin', changed_at: '2026-12-04T09:00:00.000Z' }])

    const settings = await loadClaimSettings(event)

    expect(settings).toEqual({
      claimsOpen: false,
      claimRequiresCode: true,
      limits: {
        approverWindow: 25,
        maxPendingPerProject: 100,
        maxClaimsPerProjectDay: 40,
        maxClaimsPerAccountDay: 5,
        maxClaimsPerDigestAccountDay: 3,
        pendingDays: 14,
        retentionDays: 30,
      },
      ranges: {
        approverWindow: { min: 5, max: 100 },
        maxPendingPerProject: { min: 10, max: 1000 },
        maxClaimsPerProjectDay: { min: 10, max: 500 },
        maxClaimsPerAccountDay: { min: 1, max: 10 },
        maxClaimsPerDigestAccountDay: { min: 1, max: 10 },
        pendingDays: { min: 3, max: 60 },
        retentionDays: { min: 7, max: 365 },
      },
      updatedBy: 'Darío Admin',
      updatedAt: '2026-12-04T09:00:00.000Z',
    })
    const settingsCall = fetcher.mock.calls.find(([path]) => path === '/rest/v1/claim_settings')
    expect(settingsCall?.[1]).toMatchObject({
      query: {
        select:
          'claims_open,claim_requires_code,approver_window,max_pending_per_project,max_claims_per_project_day,max_claims_per_account_day,max_claims_per_digest_account_day,pending_days,retention_days',
        limit: 1,
      },
    })
    const logCall = fetcher.mock.calls.find(([path]) => path === '/rest/v1/claim_settings_log')
    expect(logCall?.[1]).toMatchObject({
      query: { select: 'changed_by_name,changed_at', order: 'changed_at.desc', limit: 1 },
    })
  })

  it('says nobody changed them when the log is empty', async () => {
    answering([])

    expect(await loadClaimSettings(event)).toMatchObject({ updatedBy: null, updatedAt: null })
  })

  it('refuses when the database leaves a range out, rather than inventing one', async () => {
    answering()
    fetcher.mockImplementation(async (path: string) => {
      if (path === '/rest/v1/claim_settings') return [ROW]
      if (path === '/rest/v1/claim_settings_log') return []
      return RANGES.slice(1)
    })

    await expect(loadClaimSettings(event)).rejects.toThrow()
  })

  it('reads an empty answer, which is what a caller without the right gets, as a failure', async () => {
    answering()
    fetcher.mockImplementation(async (path: string) => (path.endsWith('claim_limit_ranges') ? RANGES : []))

    await expect(loadClaimSettings(event)).rejects.toThrow()
  })

  it('sends the switches and the limits by the names of their arguments', async () => {
    fetcher.mockResolvedValue(null)

    await setClaimSwitches(event, { claimsOpen: true, claimRequiresCode: true })
    await setClaimLimits(event, {
      approverWindow: 25,
      maxPendingPerProject: 100,
      maxClaimsPerProjectDay: 40,
      maxClaimsPerAccountDay: 5,
      maxClaimsPerDigestAccountDay: 3,
      pendingDays: 14,
      retentionDays: 30,
    })

    expect(
      fetcher.mock.calls.map(([path, options]) => [path, (options as { body: unknown }).body]),
    ).toEqual([
      ['/rest/v1/rpc/set_claim_settings', { p_claims_open: true, p_claim_requires_code: true }],
      [
        '/rest/v1/rpc/set_claim_limits',
        {
          p_approver_window: 25,
          p_max_pending_per_project: 100,
          p_max_claims_per_project_day: 40,
          p_max_claims_per_account_day: 5,
          p_max_claims_per_digest_account_day: 3,
          p_pending_days: 14,
          p_retention_days: 30,
        },
      ],
    ])
  })

  it("an out-of-bounds limit comes back in the database's words", async () => {
    fetcher.mockRejectedValue(
      failure(400, { code: '22023', message: 'Un límite está fuera de lo razonable.' }),
    )

    expect(
      await refusalOf(() =>
        setClaimLimits(event, {
          approverWindow: 1,
          maxPendingPerProject: 100,
          maxClaimsPerProjectDay: 40,
          maxClaimsPerAccountDay: 5,
          maxClaimsPerDigestAccountDay: 3,
          pendingDays: 14,
          retentionDays: 30,
        }),
      ),
    ).toEqual({
      status: 400,
      data: { status: 'BAD_REQUEST', message: 'Un límite está fuera de lo razonable.' },
    })
  })
})
