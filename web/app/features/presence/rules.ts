/**
 * The numbers of the farm entry records that the phone and the server both read. The others (200 entries a
 * person per Bogotá day, 15 days of age, 10 minutes ahead of the server) live in the database, named in the
 * comments of `20261202050000_site_presence.sql`.
 */

/** Entries one request may carry; the server refuses more, and so does the database. */
export const PRESENCE_MAX_EVENTS_PER_REQUEST = 50
