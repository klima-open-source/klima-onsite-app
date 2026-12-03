/**
 * `onsite.db` with its store and its lease over the one connection
 * `openOnsiteDb` keeps per runtime, and the outbox's folder on disk. Opened
 * only by what needs it — a run with a person to send for, a capture someone
 * made — never when the app loads: a phone that only marks attendance never
 * creates it. Throws when the database cannot be opened.
 */
import { openOnsiteDb } from './db';
import { createOnsiteFiles } from './files';
import { createDictationQueue } from '../inventory/dictation-queue';
import { createFramesQueue } from '../photo-day/frames-queue';
import { createSqliteLease } from './lease';
import type { OutboxDb } from './runner';
import { createSqliteOutboxStore } from './sqlite-store';

export function openOutboxDb(): OutboxDb {
  const db = openOnsiteDb();
  const files = createOnsiteFiles();
  return {
    store: createSqliteOutboxStore(db, files),
    lease: createSqliteLease(db),
    files,
    frames: createFramesQueue(db),
    dictations: createDictationQueue(db),
  };
}
