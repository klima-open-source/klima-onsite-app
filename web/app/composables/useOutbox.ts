/**
 * The reports waiting on, or already sent from, this phone.
 *
 * The list lives in `useState` so every screen sees the same queue; the data
 * itself lives in IndexedDB. Everything here that touches the device store is
 * client-only — call it from handlers, `onMounted` or a client plugin.
 */
import type { CapturedMedia, FileStorage, OutboxEntry, SyncResult } from '~/features/reports/outbox'
import type { ReportSubmission } from '~/features/reports/schemas'
import { useOnline } from '@vueuse/core'
import { APP_TIME_ZONE } from '~/config/app'
import { logger } from '~/core/logger'
import {
  acknowledgeSkips,
  isReadyToPublish,
  isWaiting,
  noteCapture,
  pruneOutbox,
  retryEntry,
  skippedNotices,
  SyncStage,
  syncOutbox,
} from '~/features/reports/outbox'
import { requestBackgroundSync } from '~/features/reports/background-sync'
import { createOutboxGateway } from '~/features/reports/services/outbox-gateway'
import { createOutboxStore } from '~/features/reports/storage/outbox-idb'
import { createCoalescingRunner, runExclusive } from '~/features/reports/sync-lock'

export function useOutbox() {
  const { user } = useAuth()
  /** The signed-in person's reports only; see `othersWaiting` for the rest. */
  const entries = useState<OutboxEntry[]>('outbox:entries', () => [])
  /** Reports someone else left unsent on this phone; they go out with that person's session. */
  const othersWaiting = useState('outbox:others-waiting', () => 0)
  const isSyncing = useState('outbox:syncing', () => false)
  const lastResult = useState<SyncResult | null>('outbox:last-result', () => null)
  /** What this phone can keep: files, text only (a private tab of Safari), or nothing (full); null until checked. */
  const fileStorage = useState<FileStorage | null>('outbox:file-storage', () => null)
  /**
   * One sender for the whole page, so a capture made during a sync gets a run
   * of its own after it. Created on the first sync, which only happens in the
   * browser: a function cannot travel in the server's payload.
   */
  const runner = useState<(() => Promise<SyncResult | null>) | null>('outbox:runner', () => null)

  /**
   * Reports the resident finished, or left half-way long enough ago, that have not gone out.
   * Those refused for access have their own notice and are not counted here.
   */
  const waitingCount = computed(() => {
    const now = new Date()
    return entries.value.filter(
      (entry) => isWaiting(entry) && !entry.accessRefused && isReadyToPublish(entry, now),
    ).length
  })
  const online = useOnline()
  /** With signal, waiting, and not on their way right now: something holds them back. */
  const stuck = computed(() => online.value && waitingCount.value > 0 && !isSyncing.value)
  const rejected = computed(() =>
    entries.value.filter((entry) => entry.stage === SyncStage.REJECTED),
  )

  /** Waiting on the phone because the server said the resident has no access to the project. */
  const blocked = computed(() =>
    entries.value.filter((entry) => isWaiting(entry) && entry.accessRefused),
  )

  /** Reports sent without some file the server refused, until the resident dismisses the notice. */
  const skipped = computed(() => skippedNotices(entries.value))

  async function load(): Promise<void> {
    const all = await createOutboxStore().list()
    const ownerId = user.value?.id
    entries.value = all.filter((entry) => entry.ownerId === ownerId)
    othersWaiting.value = all.filter(
      (entry) => entry.ownerId !== ownerId && isWaiting(entry),
    ).length
  }

  /**
   * One pass over the queue. Returns null when there was nothing to do, or
   * when another tab or the service worker is already sending — the run in
   * progress sends this queue too.
   */
  async function runOnce(): Promise<SyncResult | null> {
    const ownerId = user.value?.id
    if (!navigator.onLine || !ownerId) return null

    const store = createOutboxStore()
    isSyncing.value = true

    try {
      const result = await runExclusive(navigator.locks, async () => {
        await pruneOutbox(store, todayIn(APP_TIME_ZONE))
        return syncOutbox(store, createOutboxGateway(), ownerId)
      })
      if (result) {
        lastResult.value = result
        // The signal dropped mid-run: let the service worker finish the job
        // when it comes back, even if the app is closed by then.
        if (result.stoppedBy === 'NETWORK') void requestBackgroundSync()
      }
      return result
    } catch (err) {
      // The device store itself failed. Nothing was lost; say so in the log.
      logger.error('outbox', err)
      return null
    } finally {
      isSyncing.value = false
      await load()
    }
  }

  /** Sends whatever is waiting; asked during a sync, it sends again right after. */
  function sync(): Promise<SyncResult | null> {
    runner.value ??= createCoalescingRunner(runOnce)
    return runner.value()
  }

  /** Shows what changed, and sends it now or as soon as there is signal. */
  async function sendSoon(): Promise<void> {
    await load()
    // Without signal this just queues; the request makes sure it goes out as
    // soon as there is signal, whether or not the app is open then.
    void requestBackgroundSync()
    void sync()
  }

  /**
   * Opens a voice report with its first capture — a voice note or photo, or
   * only typed text. It is saved and reviewed as it grows, and posted once the
   * resident calls `finish`.
   */
  async function startReport(
    submission: ReportSubmission,
    first: CapturedMedia | null,
    residentText: string | null,
  ): Promise<void> {
    const ownerId = user.value?.id
    if (!ownerId) throw new Error('Inicia sesión para guardar el reporte.')
    const store = createOutboxStore()

    // The file first: an entry must never point at a file that was not stored.
    if (first) await store.saveBlob(first.meta.id, first.blob)

    await store.save({
      ownerId,
      submission,
      media: first ? [{ ...first.meta, uploaded: false }] : [],
      stage: SyncStage.PENDING,
      lastError: null,
      capturing: true,
      lastCaptureAt: new Date().toISOString(),
      residentText,
      needsReview: true,
      review: null,
    })

    await sendSoon()
  }

  async function addCapture(reportId: string, media: CapturedMedia): Promise<void> {
    const store = createOutboxStore()
    await store.saveBlob(media.meta.id, media.blob)
    await store.update(reportId, (entry) => {
      entry.media.push({ ...media.meta, uploaded: false })
      noteCapture(entry, new Date())
    })
    await sendSoon()
  }

  /** Replaces what the resident typed; null when they cleared it. */
  async function setResidentText(reportId: string, text: string | null): Promise<void> {
    await createOutboxStore().update(reportId, (entry) => {
      entry.residentText = text
      noteCapture(entry, new Date())
    })
    await sendSoon()
  }

  /** "Enviar": the report is complete and may be posted. */
  async function finish(reportId: string): Promise<void> {
    await createOutboxStore().update(reportId, (entry) => {
      entry.capturing = false
    })
    await sendSoon()
  }

  /** "Reintentar": a refused report goes back in the queue and is sent now. */
  async function retry(reportId: string): Promise<void> {
    await createOutboxStore().update(reportId, retryEntry)
    await sendSoon()
  }

  /**
   * Tries what this phone can keep: at start, so the report screen can say it
   * before a capture fails, and again when one does — the phone may have
   * filled up since.
   */
  async function checkFiles(): Promise<FileStorage> {
    fileStorage.value = await createOutboxStore().probeFiles()
    return fileStorage.value
  }

  /** The resident read the notice about a report's skipped files. */
  async function dismissSkipped(reportId: string): Promise<void> {
    await createOutboxStore().update(reportId, acknowledgeSkips)
    await load()
  }

  return {
    entries,
    othersWaiting,
    isSyncing,
    lastResult,
    fileStorage,
    checkFiles,
    waitingCount,
    stuck,
    rejected,
    blocked,
    skipped,
    dismissSkipped,
    retry,
    load,
    sync,
    startReport,
    addCapture,
    setResidentText,
    finish,
  }
}
