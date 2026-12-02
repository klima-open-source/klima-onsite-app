/**
 * The farm-entry record's store over the one `onsite.db` connection of this
 * runtime. Opened only by what has a signed-in person to work for, never when
 * the app loads: a phone without a Klima session never creates the file.
 * Throws when the database cannot be opened.
 */
import { openOnsiteDb } from '../outbox/db';
import { createPresenceStore } from './presence-store';
import type { PresenceStore } from './presence-store';

export function openPresenceStore(): PresenceStore {
  return createPresenceStore(openOnsiteDb());
}
