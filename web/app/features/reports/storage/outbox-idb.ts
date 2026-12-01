/**
 * The outbox on the phone: IndexedDB, because it is the one browser store that
 * holds files (photos, voice notes) and survives the app being closed.
 *
 * Browser-only. Call `createOutboxStore()` from a client plugin, an event
 * handler or `onMounted` — never during server rendering.
 */
import type { FileStorage, OutboxEntry, OutboxStore, StorageProbe } from '~/features/reports/outbox'
import { fileStorageOf } from '~/features/reports/outbox'

const DB_NAME = 'klima-onsite'
const DB_VERSION = 2

enum Store {
  ENTRIES = 'outbox',
  BLOBS = 'blobs',
  META = 'meta',
}

enum MetaKey {
  /** Whose session the phone has open. The service worker sends only their reports. */
  OWNER = 'owner',
}

/** Where `probeFiles` writes its test text and file, and deletes them straight after. */
const PROBE_KEY = 'klima:storage-probe'

export interface DeviceOutboxStore extends OutboxStore {
  saveBlob: (mediaId: string, blob: Blob) => Promise<void>
  /**
   * What this phone can keep, tried with real writes: a bit of text, then a
   * small file. A private tab of Safari keeps text but refuses every file; a
   * full phone refuses one or both for lack of space.
   */
  probeFiles: () => Promise<FileStorage>
  /** Who is signed in on this phone, or null when nobody is. */
  readOwner: () => Promise<string | null>
  saveOwner: (userId: string | null) => Promise<void>
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(Store.ENTRIES)) {
        db.createObjectStore(Store.ENTRIES, { keyPath: 'submission.id' })
      }
      if (!db.objectStoreNames.contains(Store.BLOBS)) db.createObjectStore(Store.BLOBS)
      if (!db.objectStoreNames.contains(Store.META)) db.createObjectStore(Store.META)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Runs one request in its own transaction and resolves once it is durable. */
async function run<T>(
  store: Store,
  mode: IDBTransactionMode,
  action: (objectStore: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase()

  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode)
      const request = action(transaction.objectStore(store))

      // Resolved on `complete`, not on the request: a write is only safe once
      // the transaction has committed, and "saved" must mean saved.
      transaction.oncomplete = () => resolve(request.result)
      // Safari's private tab fails a file with no error at all: still a failure.
      const failed = () => reject(transaction.error ?? new Error('IndexedDB refused the write.'))
      transaction.onerror = failed
      transaction.onabort = failed
    })
  } finally {
    db.close()
  }
}

/**
 * Through JSON: entries arrive wrapped in Vue's reactive proxies, which
 * IndexedDB cannot clone. An entry is plain data, so nothing is lost.
 */
function plain(entry: OutboxEntry): OutboxEntry {
  return JSON.parse(JSON.stringify(entry))
}

export function createOutboxStore(): DeviceOutboxStore {
  return {
    list: () => run<OutboxEntry[]>(Store.ENTRIES, 'readonly', (store) => store.getAll()),

    save: async (entry) => {
      await run(Store.ENTRIES, 'readwrite', (store) => store.put(plain(entry)))
    },

    update: async (reportId, change) => {
      // Read and written in one transaction: no other writer — this page, a
      // second tab, the service worker — can slip in between.
      await run<unknown>(Store.ENTRIES, 'readwrite', (store) => {
        const read = store.get(reportId)
        read.onsuccess = () => {
          const entry: OutboxEntry | undefined = read.result
          if (!entry) return
          change(entry)
          store.put(plain(entry))
        }
        return read
      })
    },

    remove: async (reportId) => {
      await run(Store.ENTRIES, 'readwrite', (store) => store.delete(reportId))
    },

    readBlob: async (mediaId) => {
      const blob = await run<unknown>(Store.BLOBS, 'readonly', (store) => store.get(mediaId))
      return blob instanceof Blob ? blob : null
    },

    saveBlob: async (mediaId, blob) => {
      await run(Store.BLOBS, 'readwrite', (store) => store.put(blob, mediaId))
    },

    removeBlob: async (mediaId) => {
      await run(Store.BLOBS, 'readwrite', (store) => store.delete(mediaId))
    },

    probeFiles: async () => {
      const probe: StorageProbe = { textKept: false, fileKept: false, fileError: undefined }
      try {
        await run(Store.META, 'readwrite', (store) => store.put('ok', PROBE_KEY))
        await run(Store.META, 'readwrite', (store) => store.delete(PROBE_KEY))
        probe.textKept = true
        const file = new Blob(['ok'], { type: 'text/plain' })
        await run(Store.BLOBS, 'readwrite', (store) => store.put(file, PROBE_KEY))
        await run(Store.BLOBS, 'readwrite', (store) => store.delete(PROBE_KEY))
        probe.fileKept = true
      } catch (err) {
        probe.fileError = err
      }
      return fileStorageOf(probe)
    },

    readOwner: async () => {
      const owner = await run<unknown>(Store.META, 'readonly', (store) => store.get(MetaKey.OWNER))
      return typeof owner === 'string' ? owner : null
    },

    saveOwner: async (userId) => {
      if (userId === null) {
        await run(Store.META, 'readwrite', (store) => store.delete(MetaKey.OWNER))
      } else {
        await run(Store.META, 'readwrite', (store) => store.put(userId, MetaKey.OWNER))
      }
    },
  }
}
