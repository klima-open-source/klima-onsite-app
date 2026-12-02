/**
 * The copy of «Lo que pediste» over the one `onsite.db` connection of this
 * runtime. Opened only when a signed-in person's home or «Avisos» asks for it,
 * never when the app loads: a phone without a Klima session never creates the
 * file. Throws when the database cannot be opened.
 */
import { openOnsiteDb } from '../outbox/db';
import { createRequestsStore } from './requests-store';
import type { RequestsStore } from './requests-store';

export function openRequestsStore(): RequestsStore {
  return createRequestsStore(openOnsiteDb());
}
