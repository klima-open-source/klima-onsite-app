/**
 * Where «Inventario hablado» is kept: dictations, movements, the learned catalogue and the balance. The only file that
 * knows their tables, functions and column names; rows are parsed on the way in and mapped to the app's own types.
 *
 * Every call carries the person's own session, so the policies of the database decide who reads and who writes — never
 * the `service_role`. A dictation's proposals are saved, and a confirmation applied, by two functions that are each one
 * transaction (`save_inventory_proposals`, `confirm_inventory_movements`): a retry never leaves a proposal twice.
 */
import type { H3Event } from 'h3'
import type { Page } from '~/features/assignments/types'
import type { Confirmation } from '~/features/inventory/schemas'
import type { KnownItem, ProposedMovement } from '~/features/inventory/extraction'
import type {
  InventoryMovement,
  ItemBalance,
  Proposals,
  SyncedMovement,
} from '~/features/inventory/types'
import { z } from 'zod'
import { APP_UTC_OFFSET } from '~/config/app'
import { normalizeItemKey } from '~/features/inventory/item-key'
import { CATALOGUE_IN_PROMPT } from '~/features/inventory/rules'
import {
  AdjustDirection,
  ExternalSyncState,
  InventoryUnit,
  MovementKind,
  MovementStatus,
  UnreadableReason,
} from '~/features/inventory/types'
import { addDays } from '~/utils/date'
import { SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Table {
  ASSIGNMENTS = '/project_assignments',
  DICTATIONS = '/inventory_dictations',
  MOVEMENTS = '/inventory_movements',
  ITEMS = '/inventory_items',
}

enum Rpc {
  CLAIM_READ = '/rpc/claim_inventory_dictation_read',
  RELEASE_READ = '/rpc/release_inventory_dictation_read',
  SAVE_TRANSCRIPT = '/rpc/save_inventory_transcript',
  SAVE_PROPOSALS = '/rpc/save_inventory_proposals',
  GIVE_UP = '/rpc/give_up_inventory_dictation',
  CONFIRM = '/rpc/confirm_inventory_movements',
  BALANCES = '/rpc/inventory_balances',
  PENDING_PUSHES = '/rpc/inventory_pending_pushes',
  RECORD_PUSH = '/rpc/record_inventory_push',
  REOPEN_PUSH = '/rpc/reopen_inventory_push',
}

/** A dictation that was never read is mentioned to the person for this long, then forgotten. */
const UNREAD_DICTATION_DAYS = 2

// ─── Rows, as the database sends them ────────────────────────────────────────

const AssignmentRowSchema = z.object({
  project_id: z.string(),
  project: z.object({ name: z.string(), code: z.string() }),
})

const DictationRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  created_by: z.string(),
  transcript: z.string().nullable(),
  read_at: z.string().nullable(),
})

const StandingRowSchema = z.object({
  id: z.string(),
  read_at: z.string().nullable(),
  unreadable_reason: z.enum(UnreadableReason).nullable(),
  created_at: z.string(),
})

const MovementRowSchema = z.object({
  id: z.string(),
  kind: z.enum(MovementKind),
  adjust_direction: z.enum(AdjustDirection).nullable(),
  item_name: z.string(),
  item_key: z.string(),
  quantity: z.number().nullable(),
  unit: z.enum(InventoryUnit),
  unit_other: z.string().nullable(),
  place: z.string().nullable(),
  note: z.string().nullable(),
  spoken_at: z.string(),
  status: z.enum(MovementStatus),
  confirmed_at: z.string().nullable(),
})

const SyncRowSchema = MovementRowSchema.extend({
  external_sync_state: z.enum(ExternalSyncState),
  external_ref: z.string().nullable(),
  external_error: z.string().nullable(),
  external_attempts: z.number(),
  project: z.object({ code: z.string(), name: z.string() }),
})

const BalanceRowSchema = z.object({
  item_key: z.string(),
  item_name: z.string(),
  unit: z.enum(InventoryUnit),
  unit_other: z.string().nullable(),
  balance: z.number(),
  moved_at: z.string(),
})

const KnownItemRowSchema = z.object({
  display_name: z.string(),
  unit: z.enum(InventoryUnit),
  unit_other: z.string().nullable(),
})

const MOVEMENT_COLUMNS =
  'id,kind,adjust_direction,item_name,item_key,quantity,unit,unit_other,place,note,spoken_at,status,confirmed_at'

function toMovement(row: z.infer<typeof MovementRowSchema>): InventoryMovement {
  return {
    id: row.id,
    status: row.status,
    spokenAt: row.spoken_at,
    confirmedAt: row.confirmed_at,
    kind: row.kind,
    adjustDirection: row.adjust_direction,
    itemName: row.item_name,
    itemKey: row.item_key,
    quantity: row.quantity,
    unit: row.unit,
    unitOther: row.unit_other,
    place: row.place,
    note: row.note,
  }
}

// ─── The person's obra and her dictations ────────────────────────────────────

export interface MyInventoryProject {
  projectId: string
  projectCode: string
  projectName: string
}

/** The obra the person is assigned to today. Her project is her assignment's, never the request's. */
export async function findMyProject(event: H3Event, userId: string): Promise<MyInventoryProject | null> {
  const rows = z.array(AssignmentRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.ASSIGNMENTS, {
      query: {
        select: 'project_id,project:projects(code,name)',
        user_id: `eq.${userId}`,
        ended_at: 'is.null',
        limit: 1,
      },
    }),
  )
  const [row] = rows
  return row
    ? { projectId: row.project_id, projectCode: row.project.code, projectName: row.project.name }
    : null
}

export interface Dictation {
  id: string
  projectId: string
  createdBy: string
  transcript: string | null
  /** Set once the proposals were made (or none found). */
  readAt: string | null
}

export async function findDictation(event: H3Event, id: string): Promise<Dictation | null> {
  const rows = z.array(DictationRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.DICTATIONS, {
      query: { select: 'id,project_id,created_by,transcript,read_at', id: `eq.${id}`, limit: 1 },
    }),
  )
  const [row] = rows
  return row
    ? {
        id: row.id,
        projectId: row.project_id,
        createdBy: row.created_by,
        transcript: row.transcript,
        readAt: row.read_at,
      }
    : null
}

/** The same id again is the same dictation: the first one stays. */
export async function createDictation(
  event: H3Event,
  dictation: { id: string; projectId: string; spokenAt: string },
): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Table.DICTATIONS, {
    method: 'POST',
    query: { on_conflict: 'id' },
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: { id: dictation.id, project_id: dictation.projectId, spoken_at: dictation.spokenAt },
  })
}

/** What Whisper wrote, kept only until the dictation is read (the door empties it with the proposals). */
export async function saveDictationTranscript(event: H3Event, id: string, transcript: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.SAVE_TRANSCRIPT, {
    method: 'POST',
    body: { p_dictation_id: id, p_transcript: transcript },
  })
}

/**
 * Claims the right to read a dictation: the number of tries made, this one included, or 0 when it is already read,
 * already being read by another request, not hers, or three tries were made.
 */
export async function claimDictationRead(event: H3Event, id: string): Promise<number> {
  return z.number().parse(
    await supabaseRequest(event, SupabaseApi.REST, Rpc.CLAIM_READ, { method: 'POST', body: { p_dictation_id: id } }),
  )
}

/** A read that failed lets go of its claim, so the next try is not turned away. */
export async function releaseDictationRead(event: H3Event, id: string): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RELEASE_READ, { method: 'POST', body: { p_dictation_id: id } })
}

/** After the third failed try: read, with no proposals and why. False when it is not time or not hers. */
export async function giveUpDictation(event: H3Event, id: string, reason: UnreadableReason): Promise<boolean> {
  return z.boolean().parse(
    await supabaseRequest(event, SupabaseApi.REST, Rpc.GIVE_UP, {
      method: 'POST',
      body: { p_dictation_id: id, p_reason: reason },
    }),
  )
}

/** The items the obra has moved before, the most recent first: what the model is shown to say them the same way. */
export async function listKnownItems(event: H3Event, projectId: string): Promise<KnownItem[]> {
  const rows = z.array(KnownItemRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.ITEMS, {
      query: {
        select: 'display_name,unit,unit_other',
        project_id: `eq.${projectId}`,
        order: 'last_seen_at.desc',
        limit: CATALOGUE_IN_PROMPT,
      },
    }),
  )
  return rows.map((row) => ({ itemName: row.display_name, unit: row.unit, unitOther: row.unit_other }))
}

/** Saves what the model proposed, whole, and marks the dictation read. How many were saved (0: already read). */
export async function saveProposals(
  event: H3Event,
  dictationId: string,
  movements: readonly ProposedMovement[],
): Promise<number> {
  const saved = await supabaseRequest(event, SupabaseApi.REST, Rpc.SAVE_PROPOSALS, {
    method: 'POST',
    body: {
      p_dictation_id: dictationId,
      p_movements: movements.map((movement) => ({
        id: movement.id,
        kind: movement.kind,
        adjust_direction: movement.adjustDirection,
        item_name: movement.itemName,
        item_key: movement.itemKey,
        quantity: movement.quantity,
        unit: movement.unit,
        unit_other: movement.unitOther,
        place: movement.place,
        note: movement.note,
      })),
    },
  })
  return z.number().parse(saved)
}

// ─── What the person sees ────────────────────────────────────────────────────

/**
 * The proposals waiting for her word, oldest first, and how many of her recent dictations the server has not been able
 * to read. «Hers» is by person: every account she has held (`accountIds`).
 */
export async function listProposals(
  event: H3Event,
  accountIds: string[],
  now: Date = new Date(),
): Promise<Proposals> {
  if (accountIds.length === 0) return { proposals: [], unreadDictations: 0, unreadableDictations: 0 }
  const since = new Date(now.getTime() - UNREAD_DICTATION_DAYS * 86_400_000).toISOString()
  const [proposals, dictations] = await Promise.all([
    supabaseRequest(event, SupabaseApi.REST, Table.MOVEMENTS, {
      query: {
        select: MOVEMENT_COLUMNS,
        status: `eq.${MovementStatus.PROPOSED}`,
        created_by: `in.(${accountIds.join(',')})`,
        order: 'created_at.asc,id.asc',
        limit: 200,
      },
    }),
    supabaseRequest(event, SupabaseApi.REST, Table.DICTATIONS, {
      query: {
        select: 'id,read_at,unreadable_reason,created_at',
        created_by: `in.(${accountIds.join(',')})`,
        created_at: `gte.${since}`,
        order: 'created_at.desc',
        limit: 50,
      },
    }),
  ])
  const recent = z.array(StandingRowSchema).parse(dictations)
  // Newest first: what was given up since the last dictation that was read well is what she is told to say again.
  const lastReadWell = recent.find((row) => row.read_at !== null && row.unreadable_reason === null)
  return {
    proposals: z.array(MovementRowSchema).parse(proposals).map(toMovement),
    unreadDictations: recent.filter((row) => row.read_at === null).length,
    unreadableDictations: recent.filter(
      (row) =>
        row.unreadable_reason !== null && (lastReadWell === undefined || row.created_at > lastReadWell.created_at),
    ).length,
  }
}

/** Applies the person's edits and discards in one go; the ids confirmed NOW (a retry answers none). */
export async function applyConfirmation(event: H3Event, confirmation: Confirmation): Promise<string[]> {
  const rows = await supabaseRequest(event, SupabaseApi.REST, Rpc.CONFIRM, {
    method: 'POST',
    body: {
      p_confirm: confirmation.confirm.map((movement) => ({
        id: movement.id,
        kind: movement.kind,
        adjust_direction: movement.adjustDirection,
        item_name: movement.itemName,
        // The key is the server's: it is never taken from the phone.
        item_key: normalizeItemKey(movement.itemName),
        quantity: movement.quantity,
        unit: movement.unit,
        unit_other: movement.unitOther,
        place: movement.place,
      })),
      p_discard: confirmation.discard,
    },
  })
  return z.array(z.string()).parse(rows)
}

/** Where a Bogotá day begins and ends, as filters on an instant read them. */
function dayRange(day: string): { from: string; to: string } {
  return { from: `${day}T00:00:00${APP_UTC_OFFSET}`, to: `${addDays(day, 1)}T00:00:00${APP_UTC_OFFSET}` }
}

/** The movements confirmed on this Bogotá day in the obra, newest first, a page at a time. */
export async function listDayMovements(
  event: H3Event,
  projectId: string,
  day: string,
  page: { limit: number; offset: number },
): Promise<Page<InventoryMovement>> {
  const { from, to } = dayRange(day)
  const rows = z.array(MovementRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.MOVEMENTS, {
      query: {
        select: MOVEMENT_COLUMNS,
        project_id: `eq.${projectId}`,
        status: `eq.${MovementStatus.CONFIRMED}`,
        // Quoted: the instant's colons are reserved inside a logic tree.
        and: `(confirmed_at.gte."${from}",confirmed_at.lt."${to}")`,
        order: 'confirmed_at.desc,id.desc',
        limit: page.limit + 1,
        offset: page.offset,
      },
    }),
  )
  return { items: rows.slice(0, page.limit).map(toMovement), hasMore: rows.length > page.limit }
}

/** The stock of each item of the obra, from confirmed movements only: a page at a time. */
export async function listBalances(
  event: H3Event,
  projectId: string,
  page: { limit: number; offset: number },
): Promise<Page<ItemBalance>> {
  const rows = z.array(BalanceRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Rpc.BALANCES, {
      method: 'POST',
      body: { p_project_id: projectId, p_limit: page.limit + 1, p_offset: page.offset },
    }),
  )
  return {
    items: rows.slice(0, page.limit).map((row) => ({
      itemKey: row.item_key,
      itemName: row.item_name,
      unit: row.unit,
      unitOther: row.unit_other,
      balance: row.balance,
      movedAt: row.moved_at,
    })),
    hasMore: rows.length > page.limit,
  }
}

// ─── The office: what waits for the platform ─────────────────────────────────

/** Confirmed and not yet sent to the platform: the states the office's filter «sin enviar» means. */
const UNSENT_STATES: readonly ExternalSyncState[] = [
  ExternalSyncState.PENDING,
  ExternalSyncState.FAILED,
  ExternalSyncState.NOT_CONFIGURED,
]

/** The confirmed movements, newest first, with the state of their hand-off; `unsent` keeps only what has not been sent. */
export async function listSyncRows(
  event: H3Event,
  filter: { unsent: boolean; limit: number; offset: number },
): Promise<Page<SyncedMovement>> {
  const query: Record<string, string | number> = {
    select: `${MOVEMENT_COLUMNS},external_sync_state,external_ref,external_error,external_attempts,project:projects(code,name)`,
    status: `eq.${MovementStatus.CONFIRMED}`,
    order: 'confirmed_at.desc,id.desc',
    limit: filter.limit + 1,
    offset: filter.offset,
  }
  if (filter.unsent) query.external_sync_state = `in.(${UNSENT_STATES.join(',')})`
  const rows = z.array(SyncRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Table.MOVEMENTS, { query }),
  )
  return {
    items: rows.slice(0, filter.limit).map((row) => ({
      ...toMovement(row),
      projectCode: row.project.code,
      projectName: row.project.name,
      externalSyncState: row.external_sync_state,
      externalRef: row.external_ref,
      externalError: row.external_error,
      externalAttempts: row.external_attempts,
    })),
    hasMore: rows.length > filter.limit,
  }
}

// ─── The hand-off to the platform ────────────────────────────────────────────

/** What waits for the platform, as the database's function answers it: confirmed movements of any obra, with their SKU. */
const PushRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  project_code: z.string(),
  project_name: z.string(),
  kind: z.enum(MovementKind),
  adjust_direction: z.enum(AdjustDirection).nullable(),
  item_name: z.string(),
  item_key: z.string(),
  platform_sku: z.string().nullable(),
  quantity: z.number().nullable(),
  unit: z.enum(InventoryUnit),
  unit_other: z.string().nullable(),
  place: z.string().nullable(),
  note: z.string().nullable(),
  spoken_at: z.string(),
  confirmed_at: z.string().nullable(),
  external_sync_state: z.enum(ExternalSyncState),
  external_attempts: z.number(),
})

export interface PushableMovement extends InventoryMovement {
  projectId: string
  projectCode: string
  projectName: string
  /** The platform's SKU for the item, when an admin linked it. */
  platformSku: string | null
  externalSyncState: ExternalSyncState
  externalAttempts: number
}

/**
 * What still has to go to the platform, of every obra, oldest first: confirmed and pending, failed or not configured,
 * with fewer than `maxAttempts` tries, and not in `exclude` (what this sweep already tried). Only the reminders robot
 * and an admin may ask: `token` is the robot's.
 */
export async function listPendingPushes(
  event: H3Event,
  token: string,
  filter: { maxAttempts: number; limit: number; exclude: string[] },
): Promise<PushableMovement[]> {
  const rows = z.array(PushRowSchema).parse(
    await supabaseRequest(event, SupabaseApi.REST, Rpc.PENDING_PUSHES, {
      method: 'POST',
      accessToken: token,
      body: { p_max_attempts: filter.maxAttempts, p_limit: filter.limit, p_exclude: filter.exclude },
    }),
  )
  return rows.map((row) => ({
    id: row.id,
    status: MovementStatus.CONFIRMED,
    spokenAt: row.spoken_at,
    confirmedAt: row.confirmed_at,
    kind: row.kind,
    adjustDirection: row.adjust_direction,
    itemName: row.item_name,
    itemKey: row.item_key,
    quantity: row.quantity,
    unit: row.unit,
    unitOther: row.unit_other,
    place: row.place,
    note: row.note,
    projectId: row.project_id,
    projectCode: row.project_code,
    projectName: row.project_name,
    platformSku: row.platform_sku,
    externalSyncState: row.external_sync_state,
    externalAttempts: row.external_attempts,
  }))
}

/** What the connector said, as the movement keeps it. */
export interface PushRecord {
  state: ExternalSyncState
  ref: string | null
  error: string | null
  attempts: number
}

/** Writes what the connector said, with the robot's token: nobody else may (the database refuses). */
export async function recordPush(event: H3Event, token: string, movementId: string, record: PushRecord): Promise<void> {
  await supabaseRequest(event, SupabaseApi.REST, Rpc.RECORD_PUSH, {
    method: 'POST',
    accessToken: token,
    body: {
      p_id: movementId,
      p_state: record.state,
      p_ref: record.ref,
      p_error: record.error,
      p_attempts: record.attempts,
    },
  })
}

/** The admin's «Reintentar»: a failure that reached its cap goes back to pending, and the reopening is recorded. */
export async function reopenPush(event: H3Event, movementId: string): Promise<boolean> {
  return z.boolean().parse(
    await supabaseRequest(event, SupabaseApi.REST, Rpc.REOPEN_PUSH, { method: 'POST', body: { p_id: movementId } }),
  )
}
