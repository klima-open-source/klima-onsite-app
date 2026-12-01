/**
 * One sender at a time. The page, a second tab and the service worker can all
 * decide to empty the outbox at the same moment — signal coming back wakes all
 * of them — and two runs at once could post the same day to Discord twice. A
 * Web Lock is shared by every tab and the service worker of the same origin.
 */

export const OUTBOX_LOCK = 'klima-outbox-sync'

/** The tag of the background sync that empties the outbox. */
export const OUTBOX_SYNC_TAG = 'klima-outbox'

/** What the service worker tells open pages after sending, so they refresh the queue. */
export const OUTBOX_SYNCED_MESSAGE = 'klima-outbox-synced'

/** The part of the Web Locks API used here; lets tests pass a stand-in. */
export interface ExclusiveLocks {
  request: <T>(
    name: string,
    options: { ifAvailable: true },
    callback: (lock: unknown) => Promise<T>,
  ) => Promise<T>
}

/**
 * Runs `task` unless someone else is already sending, in which case it returns
 * null straight away: the run in progress will send this queue too. Without
 * Web Locks (very old browsers) it simply runs.
 */
export async function runExclusive<T>(
  locks: ExclusiveLocks | undefined,
  task: () => Promise<T>,
): Promise<T | null> {
  if (!locks) return task()
  return locks.request(OUTBOX_LOCK, { ifAvailable: true }, async (lock) => (lock ? task() : null))
}

/**
 * One run at a time within the page, without dropping a request. Asked while a
 * run is under way, it answers with that run's promise and runs once more when
 * it ends — once, however many asked: the resident may record twice during one
 * sync, and the second capture has to be reviewed too. That follow-up happens
 * even when the run before it failed. Every caller gets the outcome of the last
 * run, the first that covers what they asked for: its result, or its failure.
 */
export function createCoalescingRunner<T>(run: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null
  let askedAgain = false

  async function runUntilSettled(): Promise<T> {
    try {
      let outcome: { ok: true; value: T } | { ok: false; error: unknown }
      do {
        askedAgain = false
        try {
          outcome = { ok: true, value: await run() }
        } catch (error) {
          outcome = { ok: false, error }
        }
      } while (askedAgain)
      if (!outcome.ok) throw outcome.error
      return outcome.value
    } finally {
      running = null
    }
  }

  return () => {
    if (running) {
      askedAgain = true
      return running
    }
    running = runUntilSettled()
    return running
  }
}
