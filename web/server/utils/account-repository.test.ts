import type { H3Event } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountEndReason, AccountStatus } from '~/features/people/types'
import { UserRole } from '~/types/user'
import type { User } from '~/types/user'
import { accountOf, loadAccountStatus, withAccountRole } from '~~/server/utils/account-repository'
import { nativeClientConfig } from '~~/server/utils/native-client'

// What the database knows about an account that the token does not say: its approved role and where its claim
// stands. The transport is the real one over a stand-in `$fetch`; what is asserted is whose token is sent, what is
// asked and how often, and that an outage is never read as «no role».

const logged = vi.hoisted(() => ({ error: vi.fn(() => 'logged') }))
vi.mock('~/core/logger', () => ({ logger: logged }))

const fetcher = vi.fn()

function user(role: string): User {
  return {
    id: 'u1',
    email: '',
    name: null,
    role: role as UserRole,
    created_at: '2026-12-03T10:00:00.000Z',
    updated_at: '2026-12-03T10:00:00.000Z',
  }
}

function event(): H3Event {
  return { context: {} } as H3Event
}

function failure(status: number, data: unknown): FetchError {
  const error = new FetchError(`[POST] "https://supabase.test/rest/v1/rpc/x": ${status} Error`)
  error.response = { status } as Response
  error.data = data
  return error
}

beforeEach(() => {
  fetcher.mockReset()
  logged.error.mockClear()
  vi.stubGlobal('$fetch', fetcher)
})

describe('withAccountRole', () => {
  it('keeps a role the token carries and asks the database nothing', async () => {
    const resident = user(UserRole.RESIDENT)

    expect(await withAccountRole(event(), resident, 'token')).toBe(resident)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it("fills the role from my_role() with the account's own token when the token has none", async () => {
    fetcher.mockResolvedValue('almacenista')

    const filled = await withAccountRole(event(), user(''), 'token-of-the-account')

    expect(filled.role).toBe(UserRole.STOREKEEPER)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/my_role',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer token-of-the-account' }),
      }),
    )
  })

  it('asks once per request, however many times it is asked', async () => {
    fetcher.mockResolvedValue('sst')
    const request = event()

    await withAccountRole(request, user(''), 'token')
    const second = await withAccountRole(request, user(''), 'token')

    expect(second.role).toBe(UserRole.SAFETY_OFFICER)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('leaves an account the database gives no role with none', async () => {
    fetcher.mockResolvedValue('')

    expect((await withAccountRole(event(), user(''), 'token')).role).toBe('')
  })

  it('keeps a role the app has never heard of verbatim, so the guard refuses it', async () => {
    fetcher.mockResolvedValue('superuser')

    expect((await withAccountRole(event(), user(''), 'token')).role).toBe('superuser')
  })

  it('treats a database without the function yet as an account with no role', async () => {
    fetcher.mockRejectedValue(
      failure(404, { code: 'PGRST202', message: 'Could not find the function' }),
    )

    expect((await withAccountRole(event(), user(''), 'token')).role).toBe('')
  })

  it('never reads an outage as «no role»: it fails as a connection problem', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'down' }))

    await expect(withAccountRole(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })
  })

  it('refuses an answer that is not a role', async () => {
    fetcher.mockResolvedValue({ role: 'admin' })

    await expect(withAccountRole(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })
  })
})

describe('loadAccountStatus', () => {
  it.each(Object.values(UserRole))(
    'says «activa» for %s without asking: it holds a role of the app',
    async (role) => {
      expect(await loadAccountStatus(event(), user(role), 'token')).toBe(AccountStatus.ACTIVE)
      expect(fetcher).not.toHaveBeenCalled()
    },
  )

  it.each(Object.values(AccountStatus))('maps what the database says: %s', async (status) => {
    fetcher.mockResolvedValue(status)

    expect(await loadAccountStatus(event(), user(''), 'token')).toBe(status)
    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/my_account_status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer token' }),
      }),
    )
  })

  it('asks the database for a role it does not know, which holds nothing', async () => {
    fetcher.mockResolvedValue('sin_reclamar')

    expect(await loadAccountStatus(event(), user('superuser'), 'token')).toBe(
      AccountStatus.UNCLAIMED,
    )
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('says nothing when the database has no such function yet', async () => {
    fetcher.mockRejectedValue(
      failure(404, { code: 'PGRST202', message: 'Could not find the function' }),
    )

    expect(await loadAccountStatus(event(), user(''), 'token')).toBeNull()
  })

  it('asks once per request', async () => {
    fetcher.mockResolvedValue('desactivada')
    const request = event()

    await loadAccountStatus(request, user(''), 'token')
    await loadAccountStatus(request, user(''), 'token')

    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('fails as a connection problem on an outage or a status it does not know', async () => {
    fetcher.mockRejectedValueOnce(failure(500, { message: 'down' }))
    await expect(loadAccountStatus(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })

    fetcher.mockResolvedValueOnce('otra_cosa')
    await expect(loadAccountStatus(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })
  })
})

describe('the reporting home of an approved claim account', () => {
  // An approved field person has no web account: without the native report she lands on «Usa la web». The role the
  // database gives marks her for it; the global switch still decides, and a person with a role in her token keeps
  // exactly her own per-person flag.
  const config = (enabled: boolean) =>
    vi.stubGlobal('useRuntimeConfig', () => ({
      supabaseUrl: 'https://supabase.test',
      supabaseKey: 'publishable-test-key',
      nativeReportEnabled: enabled,
      nativeMinVersion: '',
    }))

  async function screenOf(role: string, status: AccountStatus | null, enabled = true) {
    config(enabled)
    fetcher.mockResolvedValueOnce(role)
    const request = event()
    const filled = await withAccountRole(request, user(''), 'token')
    return nativeClientConfig(request, filled, status).reportScreen
  }

  it.each([UserRole.STOREKEEPER, UserRole.SAFETY_OFFICER, UserRole.RESIDENT])(
    'an approved %s from my_role() has the native report',
    async (role) => {
      expect(await screenOf(role, AccountStatus.ACTIVE)).toBe(true)
    },
  )

  it('an unclaimed or deactivated account has no role, so no native report', async () => {
    for (const status of [AccountStatus.UNCLAIMED, AccountStatus.DEACTIVATED]) {
      expect(await screenOf('', status)).toBe(false)
    }
  })

  it('the global switch off turns it off for them too', async () => {
    expect(await screenOf(UserRole.STOREKEEPER, AccountStatus.ACTIVE, false)).toBe(false)
  })

  it('a role the app does not know gets nothing', async () => {
    expect(await screenOf('superuser', null)).toBe(false)
  })

  it('an e-mail account keeps today\'s per-person flag, with or without it, asked of nobody', async () => {
    config(true)
    const request = event()
    const withFlag = await withAccountRole(request, { ...user(UserRole.RESIDENT), nativeReport: true }, 'token')
    const without = await withAccountRole(request, user(UserRole.RESIDENT), 'token')

    expect(nativeClientConfig(request, withFlag, AccountStatus.ACTIVE).reportScreen).toBe(true)
    expect(nativeClientConfig(request, without, AccountStatus.ACTIVE).reportScreen).toBe(false)
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('accountOf', () => {
  // Called once the auth API has rotated the tokens: whatever happens here, the route must still hand them over.
  // The account is then read as «nothing new»: no role, no account state, and the phone asks again later.
  it('gives the role and the status the database gives', async () => {
    fetcher.mockResolvedValueOnce('almacenista')

    const result = await accountOf(event(), user(''), 'token')

    expect(result.user.role).toBe(UserRole.STOREKEEPER)
    expect(result.account).toBe(AccountStatus.ACTIVE)
  })

  it('never throws when the database is down: the user as the token had her, no account, and a log', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'down' }))
    const signedIn = user('')

    const result = await accountOf(event(), signedIn, 'token')

    expect(result).toEqual({ user: signedIn, account: null, endReason: null })
    expect(logged.error).toHaveBeenCalled()
  })

  it('reads a status it does not know as no account, and keeps the role it did get', async () => {
    fetcher.mockResolvedValueOnce('').mockResolvedValueOnce('algo_nuevo')

    const result = await accountOf(event(), user(''), 'token')

    expect(result.user.role).toBe('')
    expect(result.account).toBeNull()
    expect(logged.error).toHaveBeenCalledOnce()
  })

  it('keeps the role when only the status fails', async () => {
    fetcher.mockResolvedValueOnce('sst').mockRejectedValueOnce(failure(500, { message: 'down' }))

    const result = await accountOf(event(), user(''), 'token')

    expect(result.user.role).toBe(UserRole.SAFETY_OFFICER)
    expect(result.account).toBe(AccountStatus.ACTIVE)
  })

  it('asks nothing of an account that holds a role in its token', async () => {
    const resident = user(UserRole.RESIDENT)

    expect(await accountOf(event(), resident, 'token')).toEqual({
      user: resident,
      account: AccountStatus.ACTIVE,
      endReason: null,
    })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('a phone\'s account that holds a person comes with her id and her own name, asked with its own token', async () => {
    fetcher.mockResolvedValueOnce('almacenista').mockResolvedValueOnce({ id: 'person-1', name: 'Ana Gómez' })

    const result = await accountOf(event(), user(''), 'device-token')

    expect(result.user).toMatchObject({ personId: 'person-1', name: 'Ana Gómez', role: UserRole.STOREKEEPER })
    expect(fetcher.mock.calls.map(([url]) => String(url).split('/').pop())).toEqual(['my_role', 'my_person'])
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ headers: { Authorization: 'Bearer device-token' } })
  })

  it('keeps a name the token already carries, and gives an e-mail account no person: its own id is hers', async () => {
    fetcher.mockResolvedValueOnce('almacenista').mockResolvedValueOnce({ id: 'person-1', name: 'Ana Gómez' })
    const named = await accountOf(event(), { ...user(''), name: 'Nombre propio' }, 'token')
    expect(named.user.name).toBe('Nombre propio')
    expect(named.user.personId).toBe('person-1')

    fetcher.mockReset()
    const office = await accountOf(event(), { ...user(UserRole.RESIDENT), email: 'ana@example.com' }, 'token')
    expect(office.user.personId).toBeUndefined()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('an account bound to nobody has no person, and a person the database cannot give is not an error', async () => {
    fetcher.mockResolvedValueOnce('almacenista').mockResolvedValueOnce(null)
    expect((await accountOf(event(), user(''), 'token')).user.personId).toBeUndefined()

    fetcher.mockReset()
    fetcher.mockResolvedValueOnce('almacenista').mockRejectedValueOnce(failure(500, { message: 'down' }))
    const result = await accountOf(event(), user(''), 'token')
    expect(result.user.role).toBe(UserRole.STOREKEEPER)
    expect(result.user.personId).toBeUndefined()
    expect(logged.error).toHaveBeenCalled()
  })

  it.each([
    ['other_phone', AccountEndReason.OTHER_PHONE],
    ['access_restored', AccountEndReason.ACCESS_RESTORED],
    ['no_longer_active', AccountEndReason.NO_LONGER_ACTIVE],
  ])('a deactivated account says why, from what the record holds (%s)', async (word, reason) => {
    fetcher.mockResolvedValueOnce('').mockResolvedValueOnce('desactivada').mockResolvedValueOnce(word)

    const result = await accountOf(event(), user(''), 'token')

    expect(result.account).toBe(AccountStatus.DEACTIVATED)
    expect(result.endReason).toBe(reason)
  })

  it('only a deactivated account is asked why; a reason it does not know, or a database that fails, is no reason', async () => {
    fetcher.mockResolvedValueOnce('').mockResolvedValueOnce('sin_reclamar')
    expect((await accountOf(event(), user(''), 'token')).endReason).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(2)

    fetcher.mockReset()
    fetcher.mockResolvedValueOnce('').mockResolvedValueOnce('desactivada').mockResolvedValueOnce('algo_nuevo')
    expect((await accountOf(event(), user(''), 'token')).endReason).toBeNull()
  })
})
