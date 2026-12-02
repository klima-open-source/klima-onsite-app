/**
 * The numbers of the farm entry records, in one place for the phone and the server. The database applies its
 * own copy of the ones it enforces (`20261202050000_site_presence.sql`, named there the same); a test keeps
 * the two equal.
 */

/** Entries one request may carry; the server refuses more, and so does the database. */
export const PRESENCE_MAX_EVENTS_PER_REQUEST = 50

/** Entries one person may store per calendar day in Bogotá (by `occurredAt`); the rest is `tope_diario`. */
export const PRESENCE_MAX_EVENTS_PER_DAY = 200

/** An entry older than this, by its corrected time, is `antiguo` (the days a phone may stay without signal). */
export const PRESENCE_MAX_AGE_DAYS = 15

/** A time later than the server's now by more than this is stored as the server's now, with the phone's kept. */
export const PRESENCE_CLOCK_AHEAD_MINUTES = 10

/** Farms the catalog serves at most (the rows Supabase's API serves by default). */
export const PRESENCE_MAX_FARMS = 1_000
