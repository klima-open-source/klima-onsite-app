/**
 * The copy of «Cómo va la obra» over the one `onsite.db` connection of this runtime. Opened only when a signed-in
 * person's home or the screen asks for it, never when the app loads: a phone without a Klima session never creates the
 * file. Throws when the database cannot be opened.
 */
import { openOnsiteDb } from '../outbox/db';
import { createScheduleStore } from './schedule-store';
import type { ScheduleStore } from './schedule-store';

export function openScheduleStore(): ScheduleStore {
  return createScheduleStore(openOnsiteDb());
}
