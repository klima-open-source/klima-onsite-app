/**
 * @jest-environment node
 */
import fs from 'fs';
import type {
  OutboxEntry,
  OutboxStore,
  StoredFile,
} from '~/features/reports/outbox';
import { noteCapture } from '~/features/reports/outbox';
import { newPhone, pathOf } from '../../../test-support/sqlite-phone';
import {
  describeOutboxRules,
  type MakeHarness,
} from '../../../test-support/outbox-rules';

// One contract, two stores: the reference is the in-memory store the web's
// outbox.test.ts runs its rules on (the stand-in for IndexedDB there); the
// other is onsite.db. A rule that holds for one and not the other fails here.

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const bytes = (content: string) => Buffer.byteLength(content);

/** `memoryStore` of web/app/features/reports/outbox.test.ts, over files that only know their size. */
const memoryHarness: MakeHarness = async (entries, files = {}) => {
  const byId = new Map(entries.map(item => [item.submission.id, clone(item)]));
  const kept = new Map<string, StoredFile>(
    Object.entries(files).map(([id, content]) => [
      id,
      { size: bytes(content) },
    ]),
  );
  const store: OutboxStore<StoredFile> = {
    list: async () => [...byId.values()].map(item => clone(item)),
    save: async item => {
      byId.set(item.submission.id, clone(item));
    },
    update: async (id, change) => {
      const item = byId.get(id);
      if (!item) return;
      const changed = clone(item);
      change(changed);
      byId.set(id, clone(changed));
    },
    remove: async id => {
      byId.delete(id);
    },
    readBlob: async id => kept.get(id) ?? null,
    removeBlob: async id => {
      kept.delete(id);
    },
  };
  return {
    store,
    get: async id => byId.get(id),
    hasFile: async id => kept.has(id),
    captureAgain: async (reportId, media, now) => {
      kept.set(media.id, { size: bytes(media.id) });
      await store.update(reportId, item => {
        item.media.push(media);
        noteCapture(item, now);
      });
    },
  };
};

/** onsite.db on a real SQLite file, files on a real disk. */
const sqliteHarness: MakeHarness = async (entries, files = {}) => {
  const phone = newPhone();
  const { store } = phone;
  async function seed(item: OutboxEntry): Promise<void> {
    const owner = phone.as(item.ownerId);
    for (const media of item.media) {
      const content = files[media.id];
      if (content !== undefined) {
        await owner.saveFile(
          media.id,
          item.submission.id,
          phone.captureFile(media.id, content),
          media.mime,
        );
      } else if (!media.uploaded && !media.skipped) {
        // No content: kept, then lost — the phone freed the space, say.
        const kept = await owner.saveFile(
          media.id,
          item.submission.id,
          phone.captureFile(media.id, 'perdido'),
          media.mime,
        );
        fs.rmSync(pathOf(kept.uri));
      }
    }
    await owner.save(item);
  }
  for (const item of entries) await seed(item);
  return {
    store,
    // Anyone's entry, straight from the file: the tests look at what is kept.
    get: async id => {
      const [row] = phone.db.execute(
        'SELECT entry_json FROM outbox_entries WHERE report_id = ?',
        [id],
      ).rows;
      return row
        ? (JSON.parse(String(row.entry_json)) as OutboxEntry)
        : undefined;
    },
    hasFile: async id => (await store.readBlob(id)) !== null,
    captureAgain: async (reportId, media, now) => {
      await store.saveFile(
        media.id,
        reportId,
        phone.captureFile(media.id, media.id),
        media.mime,
      );
      await store.update(reportId, item => {
        item.media.push(media);
        noteCapture(item, now);
      });
    },
  };
};

describeOutboxRules('the reference store', memoryHarness);
describeOutboxRules('onsite.db', sqliteHarness);
