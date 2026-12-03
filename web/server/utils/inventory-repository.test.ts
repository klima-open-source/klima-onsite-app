import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdjustDirection, ExternalSyncState, InventoryUnit, MovementKind, UnreadableReason } from '~/features/inventory/types'
import {
  applyConfirmation,
  createDictation,
  findDictation,
  findMyProject,
  listBalances,
  listDayMovements,
  listKnownItems,
  listProposals,
  listPendingPushes,
  claimDictationRead,
  giveUpDictation,
  releaseDictationRead,
  reopenPush,
  saveDictationTranscript,
  listSyncRows,
  recordPush,
  saveProposals,
} from '~~/server/utils/inventory-repository'

// Where the spoken inventory is kept: which tables and functions, whose rows are asked for, the Bogotá day, the pages,
// and that a retry saves nothing twice. Supabase is a stand-in answering as PostgREST does.

const { supabaseRequest } = vi.hoisted(() => ({
  supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>(),
}))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  supabaseRequest,
}))

const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const ID = '50000000-0000-4000-8000-000000000001'
const ME = ['00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002']
const event = { context: { accessToken: 'token' } } as unknown as H3Event

const movementRow = (over: Record<string, unknown> = {}) => ({
  id: ID,
  kind: 'entrada',
  adjust_direction: null,
  item_name: 'paneles',
  item_key: 'panel',
  quantity: 40,
  unit: 'unidad',
  unit_other: null,
  place: null,
  note: null,
  spoken_at: '2026-12-03T15:00:00Z',
  status: 'confirmado',
  confirmed_at: '2026-12-03T15:01:00Z',
  ...over,
})

function call(index = 0) {
  const [, api, path, request] = supabaseRequest.mock.calls[index] ?? []
  return { api, path, request }
}

beforeEach(() => {
  supabaseRequest.mockReset()
})

describe('the person\'s obra', () => {
  it('is her assignment in force, never anything the request said', async () => {
    supabaseRequest.mockResolvedValueOnce([{ project_id: PROJECT, project: { code: '0054', name: 'Magangué' } }])

    await expect(findMyProject(event, 'user-1')).resolves.toEqual({
      projectId: PROJECT,
      projectCode: '0054',
      projectName: 'Magangué',
    })
    expect(call().path).toBe('/project_assignments')
    expect(call().request?.query).toMatchObject({ user_id: 'eq.user-1', ended_at: 'is.null' })
  })

  it('is null without an assignment', async () => {
    supabaseRequest.mockResolvedValueOnce([])
    await expect(findMyProject(event, 'user-1')).resolves.toBeNull()
  })
})

describe('dictations', () => {
  it('a dictation sent twice is one: the first stays', async () => {
    supabaseRequest.mockResolvedValueOnce(null)
    await createDictation(event, { id: ID, projectId: PROJECT, spokenAt: '2026-12-03T15:00:00Z' })

    expect(call().path).toBe('/inventory_dictations')
    expect(call().request).toMatchObject({
      method: 'POST',
      query: { on_conflict: 'id' },
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: { id: ID, project_id: PROJECT, spoken_at: '2026-12-03T15:00:00Z' },
    })
  })

  it('finds one with what it holds', async () => {
    supabaseRequest.mockResolvedValueOnce([
      { id: ID, project_id: PROJECT, created_by: 'u', transcript: 'llegaron 40 paneles', read_at: null },
    ])
    await expect(findDictation(event, ID)).resolves.toEqual({
      id: ID,
      projectId: PROJECT,
      createdBy: 'u',
      transcript: 'llegaron 40 paneles',
      readAt: null,
    })
  })

  it('learned items come most recent first, as many as the model is shown', async () => {
    supabaseRequest.mockResolvedValueOnce([{ display_name: 'Panel', unit: 'unidad', unit_other: null }])
    await expect(listKnownItems(event, PROJECT)).resolves.toEqual([
      { itemName: 'Panel', unit: InventoryUnit.UNIT, unitOther: null },
    ])
    expect(call().request?.query).toMatchObject({ order: 'last_seen_at.desc', limit: 40 })
  })

  it('proposals are saved through the function that saves them whole and marks the dictation read', async () => {
    supabaseRequest.mockResolvedValueOnce(2)
    const saved = await saveProposals(event, ID, [
      {
        id: ID,
        kind: MovementKind.ADJUST,
        adjustDirection: AdjustDirection.SUBTRACT,
        itemName: 'palas',
        itemKey: 'pala',
        quantity: null,
        unit: InventoryUnit.OTHER,
        unitOther: 'cuñete',
        place: null,
        note: null,
      },
    ])

    expect(saved).toBe(2)
    expect(call().path).toBe('/rpc/save_inventory_proposals')
    expect(call().request?.body).toEqual({
      p_dictation_id: ID,
      p_movements: [
        {
          id: ID, kind: 'ajuste', adjust_direction: 'resta', item_name: 'palas', item_key: 'pala', quantity: null,
          unit: 'otro', unit_other: 'cuñete', place: null, note: null,
        },
      ],
    })
  })
})

describe('what the person sees', () => {
  it('asks for the proposals of every account of hers, and counts what could not be read yet', async () => {
    supabaseRequest.mockResolvedValueOnce([movementRow({ status: 'propuesto', confirmed_at: null, quantity: null })])
    supabaseRequest.mockResolvedValueOnce([
      { id: 'a', read_at: null, unreadable_reason: null, created_at: '2026-12-03T19:00:00Z' },
      { id: 'b', read_at: null, unreadable_reason: null, created_at: '2026-12-03T18:00:00Z' },
    ])

    const result = await listProposals(event, ME, new Date('2026-12-03T20:00:00Z'))

    expect(result.proposals).toHaveLength(1)
    expect(result.proposals[0]).toMatchObject({ quantity: null, status: 'propuesto' })
    expect(result.unreadDictations).toBe(2)
    expect(result.unreadableDictations).toBe(0)
    expect(call(0).request?.query).toMatchObject({ status: 'eq.propuesto', created_by: `in.(${ME.join(',')})` })
    expect(call(1).request?.query).toMatchObject({ created_at: 'gte.2026-12-01T20:00:00.000Z' })
  })

  it('tells to dictate again only what was given up since the last dictation that was read well', async () => {
    supabaseRequest.mockResolvedValueOnce([])
    supabaseRequest.mockResolvedValueOnce([
      { id: 'new', read_at: '2026-12-03T19:00:00Z', unreadable_reason: 'lectura', created_at: '2026-12-03T19:00:00Z' },
      { id: 'ok', read_at: '2026-12-03T18:00:00Z', unreadable_reason: null, created_at: '2026-12-03T18:00:00Z' },
      { id: 'old', read_at: '2026-12-03T17:00:00Z', unreadable_reason: 'transcripcion', created_at: '2026-12-03T17:00:00Z' },
    ])

    const result = await listProposals(event, ME, new Date('2026-12-03T20:00:00Z'))

    expect(result.unreadableDictations).toBe(1)
    expect(result.unreadDictations).toBe(0)
  })

  it('reads nothing for an account with nobody behind it', async () => {
    await expect(listProposals(event, [])).resolves.toEqual({ proposals: [], unreadDictations: 0, unreadableDictations: 0 })
    expect(supabaseRequest).not.toHaveBeenCalled()
  })

  it('the day is the Bogotá one, a page at a time, and says whether more follow', async () => {
    supabaseRequest.mockResolvedValueOnce([movementRow(), movementRow({ id: 'b' }), movementRow({ id: 'c' })])

    const page = await listDayMovements(event, PROJECT, '2026-12-03', { limit: 2, offset: 4 })

    expect(page.items.map((m) => m.id)).toEqual([ID, 'b'])
    expect(page.hasMore).toBe(true)
    expect(call().request?.query).toMatchObject({
      project_id: `eq.${PROJECT}`,
      status: 'eq.confirmado',
      and: '(confirmed_at.gte."2026-12-03T00:00:00-05:00",confirmed_at.lt."2026-12-04T00:00:00-05:00")',
      limit: 3,
      offset: 4,
    })
  })

  it('the balances come from the database\'s own sum, a page at a time', async () => {
    supabaseRequest.mockResolvedValueOnce([
      { item_key: 'panel', item_name: 'paneles', unit: 'unidad', unit_other: null, balance: 28, moved_at: '2026-12-03T15:00:00Z' },
    ])

    const page = await listBalances(event, PROJECT, { limit: 30, offset: 0 })

    expect(page).toEqual({
      items: [{ itemKey: 'panel', itemName: 'paneles', unit: 'unidad', unitOther: null, balance: 28, movedAt: '2026-12-03T15:00:00Z' }],
      hasMore: false,
    })
    expect(call().path).toBe('/rpc/inventory_balances')
    expect(call().request?.body).toEqual({ p_project_id: PROJECT, p_limit: 31, p_offset: 0 })
  })

  it('confirming sends the whole movement as she left it, and answers what was confirmed now', async () => {
    supabaseRequest.mockResolvedValueOnce([ID])

    const confirmed = await applyConfirmation(event, {
      confirm: [
        {
          id: ID, kind: MovementKind.OUT, adjustDirection: null, itemName: 'Cables', quantity: 3,
          unit: InventoryUnit.ROLL, unitOther: null, place: 'mesa 3',
        },
      ],
      discard: ['60000000-0000-4000-8000-000000000001'],
    })

    expect(confirmed).toEqual([ID])
    expect(call().path).toBe('/rpc/confirm_inventory_movements')
    expect(call().request?.body).toMatchObject({
      p_confirm: [{ id: ID, kind: 'salida', quantity: 3, unit: 'rollo', place: 'mesa 3', item_name: 'Cables', item_key: 'cable' }],
      p_discard: ['60000000-0000-4000-8000-000000000001'],
    })
  })
})

describe('the office\'s list', () => {
  const syncRow = (over: Record<string, unknown> = {}) => ({
    ...movementRow(),
    external_sync_state: 'no_configurado',
    external_ref: null,
    external_error: null,
    external_attempts: 0,
    project: { code: '0054', name: 'Magangué' },
    ...over,
  })

  it('lists the confirmed movements with how their hand-off stands', async () => {
    supabaseRequest.mockResolvedValueOnce([syncRow()])
    const page = await listSyncRows(event, { unsent: false, limit: 30, offset: 0 })

    expect(page.items[0]).toMatchObject({ projectCode: '0054', externalSyncState: ExternalSyncState.NOT_CONFIGURED })
    expect(call().request?.query).not.toHaveProperty('external_sync_state')
  })

  it('«sin enviar» keeps what is pending, failed or not configured — never what was sent', async () => {
    supabaseRequest.mockResolvedValueOnce([])
    await listSyncRows(event, { unsent: true, limit: 30, offset: 0 })

    expect(call().request?.query).toMatchObject({ external_sync_state: 'in.(pendiente,fallido,no_configurado)' })
  })
})

describe('reading a dictation, one request at a time', () => {
  it('claims it through the door that counts the tries', async () => {
    supabaseRequest.mockResolvedValueOnce(2)

    await expect(claimDictationRead(event, ID)).resolves.toBe(2)

    expect(call().path).toBe('/rpc/claim_inventory_dictation_read')
    expect(call().request?.body).toEqual({ p_dictation_id: ID })
  })

  it('lets go of the claim, gives up after the third try, and writes the transcript only through its door', async () => {
    supabaseRequest.mockResolvedValueOnce(null)
    await releaseDictationRead(event, ID)
    expect(call(0).path).toBe('/rpc/release_inventory_dictation_read')

    supabaseRequest.mockResolvedValueOnce(true)
    await expect(giveUpDictation(event, ID, UnreadableReason.READING)).resolves.toBe(true)
    expect(call(1).request?.body).toEqual({ p_dictation_id: ID, p_reason: 'lectura' })

    supabaseRequest.mockResolvedValueOnce(null)
    await saveDictationTranscript(event, ID, 'llegaron 40 paneles')
    expect(call(2).path).toBe('/rpc/save_inventory_transcript')
  })
})

describe('the hand-off to the platform', () => {
  const pushRow = {
    id: ID, project_id: PROJECT, project_code: '0054', project_name: 'Magangué', kind: 'entrada', adjust_direction: null,
    item_name: 'paneles', item_key: 'panel', platform_sku: 'SKU-1', quantity: 40, unit: 'unidad', unit_other: null,
    place: null, note: null, spoken_at: '2026-12-03T15:00:00Z', confirmed_at: '2026-12-03T15:01:00Z',
    external_sync_state: 'fallido', external_attempts: 1,
  }

  it('asks the robot\'s door for what waits, of every obra, with the SKU, under the cap and without what was tried', async () => {
    supabaseRequest.mockResolvedValueOnce([pushRow])

    const rows = await listPendingPushes(event, 'robot-token', { maxAttempts: 5, limit: 20, exclude: ['x'] })

    expect(rows[0]).toMatchObject({ projectId: PROJECT, projectCode: '0054', platformSku: 'SKU-1', externalAttempts: 1, externalSyncState: 'fallido' })
    expect(call().path).toBe('/rpc/inventory_pending_pushes')
    expect(call().request).toMatchObject({
      accessToken: 'robot-token',
      body: { p_max_attempts: 5, p_limit: 20, p_exclude: ['x'] },
    })
  })

  it('writes what the connector said through the robot\'s door, with the robot\'s token', async () => {
    supabaseRequest.mockResolvedValueOnce(null)
    await recordPush(event, 'robot-token', ID, { state: ExternalSyncState.SENT, ref: 'PLAT-1', error: null, attempts: 2 })

    expect(call().path).toBe('/rpc/record_inventory_push')
    expect(call().request).toMatchObject({
      accessToken: 'robot-token',
      body: { p_id: ID, p_state: 'enviado', p_ref: 'PLAT-1', p_error: null, p_attempts: 2 },
    })
  })

  it('reopens a failure through the admin\'s door, and says whether there was one to reopen', async () => {
    supabaseRequest.mockResolvedValueOnce(true)
    await expect(reopenPush(event, ID)).resolves.toBe(true)
    expect(call().path).toBe('/rpc/reopen_inventory_push')
    expect(call().request?.body).toEqual({ p_id: ID })
  })
})
