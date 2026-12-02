import type { LatLng } from '~/features/reports/types'

/**
 * Whether the phone entered a farm's area (after staying in it, with the time it entered) or left it: the
 * database's `presence_kind`.
 */
export enum PresenceKind {
  ARRIVAL = 'llegada',
  DEPARTURE = 'salida',
}

/**
 * What became of one entry of a batch: the database's `presence_event_outcome`. Every one is final for the
 * phone, which takes the entry out of its queue whatever it is.
 */
export enum PresenceOutcome {
  STORED = 'guardado',
  /** That id was already stored: a retry after a lost answer. */
  DUPLICATE = 'repetido',
  /** The entry could not be read: no valid id, farm, kind, time or phone, or an account that is not a uuid. */
  INVALID = 'invalido',
  /** Older than 15 days. */
  TOO_OLD = 'antiguo',
  /**
   * At that time the person had not accepted terms that cover it (any for a technician; one that covers the
   * entry record of every account for anyone else), or had withdrawn.
   */
  NO_TERMS = 'sin_terminos',
  /** Not an active farm of the account's kind. */
  UNKNOWN_FARM = 'granja_desconocida',
  /** The person's entries of that Bogotá day are already at the cap. */
  DAILY_CAP = 'tope_diario',
  /** Recorded under another account than the session's: nothing stored, never to be sent with this session. */
  OTHER_ACCOUNT = 'cuenta_distinta',
}

/** One entry's outcome, in the place it had in the request; `id` is the entry's when it was a readable one. */
export interface PresenceResult {
  id: string | null
  outcome: PresenceOutcome
}

/** The answer to a batch: one result per entry sent, in the same order. */
export interface PresenceReceipt {
  results: PresenceResult[]
}

/** A farm the phone watches to tell when it enters it: never a person's position, the farm's own point. */
export interface WatchedFarm {
  id: string
  code: string
  /** Null when the person has no link to the farm: the phone shows its code. */
  name: string | null
  site: LatLng
  radiusM: number
}

/** The farms the phone watches and the version of that list (the ETag it asks again with). */
export interface WatchedFarmCatalog {
  version: string
  farms: WatchedFarm[]
}
