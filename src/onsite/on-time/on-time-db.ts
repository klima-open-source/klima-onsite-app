/**
 * The copy of «Reportes a tiempo» over the one `onsite.db` connection of this
 * runtime. Opened only when a signed-in person's home or «Mi registro» asks for
 * it, never when the app loads: a phone without a Klima session never creates
 * the file. Throws when the database cannot be opened.
 */
import { openOnsiteDb } from '../outbox/db';
import { createOnTimeStore } from './on-time-store';
import type { OnTimeStore } from './on-time-store';

export function openOnTimeStore(): OnTimeStore {
  return createOnTimeStore(openOnsiteDb());
}
