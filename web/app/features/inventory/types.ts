/**
 * «Inventario hablado»: what the storekeeper says becomes movements of the obra's stock. These are the app's own
 * types, shared by the server, the web and the phone; the values of every enum are the database's
 * (`20261203040000_inventory.sql`).
 */

/** What happened to the stock. */
export enum MovementKind {
  /** Something arrived: adds to the stock. */
  IN = 'entrada',
  /** Something left: takes from the stock. */
  OUT = 'salida',
  /** Something came BACK to the store: adds to the stock. */
  RETURN = 'devolucion',
  /** A correction, up or down (`AdjustDirection`). */
  ADJUST = 'ajuste',
}

/** Which way a correction goes. Only an `ajuste` has one. */
export enum AdjustDirection {
  ADD = 'suma',
  SUBTRACT = 'resta',
}

/** A small closed set; anything else is `OTHER`, with the words said kept in `unitOther`. */
export enum InventoryUnit {
  UNIT = 'unidad',
  BOX = 'caja',
  ROLL = 'rollo',
  METER = 'metro',
  KILO = 'kilo',
  LITER = 'litro',
  BAG = 'bolsa',
  PACK = 'paquete',
  PAIR = 'par',
  OTHER = 'otro',
}

/** Where a movement stands: the model's reading, the person's word, or thrown away. */
export enum MovementStatus {
  PROPOSED = 'propuesto',
  CONFIRMED = 'confirmado',
  DISCARDED = 'descartado',
}

/** What became of the hand-off to the external inventory platform (`docs/inventario-conector.md`). */
export enum ExternalSyncState {
  PENDING = 'pendiente',
  SENT = 'enviado',
  FAILED = 'fallido',
  NOT_CONFIGURED = 'no_configurado',
}

/** Why a dictation was given up after three tries: which stage could not be done. */
export enum UnreadableReason {
  TRANSCRIPTION = 'transcripcion',
  READING = 'lectura',
}

/** What is said of a movement: the fields of a proposal, the person's to edit before confirming. */
export interface MovementFields {
  kind: MovementKind
  /** Set exactly when `kind` is an adjustment. */
  adjustDirection: AdjustDirection | null
  /** The item as it was said. */
  itemName: string
  /** The normalised key the balance and the catalogue group by. */
  itemKey: string
  /** Null only while it is a proposal: the number the person did not say is hers to fill in. */
  quantity: number | null
  unit: InventoryUnit
  /** The words said, exactly when `unit` is `OTHER`. */
  unitOther: string | null
  /** Where it went to or came from, in the words said. */
  place: string | null
  note: string | null
}

/** A movement as the phone shows it. */
export interface InventoryMovement extends MovementFields {
  id: string
  status: MovementStatus
  spokenAt: string
  confirmedAt: string | null
}

/** The stock of one item, in one unit, from confirmed movements only. */
export interface ItemBalance {
  itemKey: string
  itemName: string
  unit: InventoryUnit
  unitOther: string | null
  balance: number
  movedAt: string
}

/** What a proposal is shown with, and what the person has not said yet. */
export interface Proposals {
  proposals: InventoryMovement[]
  /** Dictations the server has not been able to read yet (still being tried): the phone says it tries again by itself. */
  unreadDictations: number
  /** Dictations given up after three tries, since the last one that was read: «díctala de nuevo». */
  unreadableDictations: number
}

/** A movement in the office's list, with the state of its hand-off to the platform. */
export interface SyncedMovement extends InventoryMovement {
  projectCode: string
  projectName: string
  externalSyncState: ExternalSyncState
  externalRef: string | null
  externalError: string | null
  externalAttempts: number
}

/** The office's list: every confirmed movement, or only those that have not reached the platform. */
export enum SyncFilter {
  ALL = 'all',
  UNSENT = 'unsent',
}
