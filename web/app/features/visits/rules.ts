/**
 * The numbers of an O&M visit that the phone and the server both read. The
 * rules about alerts live in the database, named in its comments; these are
 * the ones the app applies itself.
 */

/** Readings one request may carry; the database refuses more. */
export const MAX_FIXES_PER_REQUEST = 50

/** A reading vaguer than this (metres of accuracy) says nothing about where the phone is. */
export const OM_MAX_ACCURACY_M = 500

/** A farm's radius when its record has none; also what a radius out of bounds falls back to. */
export const OM_DEFAULT_RADIUS_M = 300

/** The smallest and the largest radius a farm may have. */
export const OM_MIN_RADIUS_M = 100
export const OM_MAX_RADIUS_M = 2000

/** How far beyond the radius (and the reading's own accuracy) is still doubtful, never «far». */
export const OM_FAR_MARGIN_M = 250

/** What a technician may type into the report of a visit: what the database keeps. */
export const MAX_VISIT_TEXT_CHARS = 4000
