/** The limits and addresses of «Inventario hablado», one place for the server, the web and the phone. */
/** The item as said, and where it went to or came from: the database's own limits. */
export const ITEM_NAME_MAX = 80
export const PLACE_MAX = 80
export const NOTE_MAX = 200
export const UNIT_OTHER_MAX = 20
export const QUANTITY_MAX = 1_000_000
/** What a single dictation may hold: more is cut, never read half. */
export const MAX_MOVEMENTS_PER_DICTATION = 30
/** Known items of the obra shown to the model, so it matches what was said before. */
export const CATALOGUE_IN_PROMPT = 40
/** The most a list answers at once. */
export const INVENTORY_PAGE_SIZE = 30

/** Pushes to the platform tried for one movement before it is left for a person to look at. */
export const MAX_PUSH_ATTEMPTS = 5
/** Movements asked of the database in one batch of the sweep. */
export const PUSH_BATCH_SIZE = 20
/** The most a sweep works: past it, what is left waits for the next one. */
export const PUSH_SWEEP_BUDGET_MS = 60_000
/** Reads of one dictation before it is given up as unreadable (the database counts them). */
export const MAX_READ_ATTEMPTS = 3

/** What a dictation's audio is sent as, and its fields. */
export enum DictationField {
  ID = 'id',
  SPOKEN_AT = 'spokenAt',
  /** What time the phone thinks it is as it sends: a clock that is wrong moves the time it said. */
  CLIENT_NOW = 'clientNow',
  FILE = 'file',
}

export enum InventoryEndpoint {
  DICTATIONS = '/api/inventory/dictations',
  PROPOSALS = '/api/inventory/proposals',
  CONFIRMATIONS = '/api/inventory/confirmations',
  MOVEMENTS = '/api/inventory/movements',
  BALANCES = '/api/inventory/balances',
  SYNC = '/api/inventory/sync',
}

/** `/api/inventory/movements/<id>/reopen`: the admin's «Reintentar». */
export function reopenPushPath(movementId: string): string {
  return `${InventoryEndpoint.MOVEMENTS}/${movementId}/reopen`
}
