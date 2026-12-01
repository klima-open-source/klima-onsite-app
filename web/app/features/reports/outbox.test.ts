import type { OutboxEntry, OutboxMedia, OutboxStore, ReportsGateway } from './outbox'
import type { ReviewOutcome } from '~/features/reports/review'
import type { ReportSubmission } from '~/features/reports/schemas'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import { ChecklistItem } from '~/features/reports/checklist'
import { MAX_MEDIA_BYTES } from '~/features/reports/media'
import { ReviewStatus } from '~/features/reports/review'
import { reportName } from '~/features/reports/today'
import { MediaKind } from '~/features/reports/types'
import { createOutboxGateway } from './services/outbox-gateway'
import {
  acknowledgeSkips,
  FileStorage,
  fileStorageOf,
  noteCapture,
  pruneOutbox,
  retryEntry,
  SkipReason,
  skippedNotices,
  SyncStage,
  syncOutbox,
} from './outbox'

// The outbox is the promise the app makes to someone standing in a field with
// no signal: what you saved will arrive, once, in order. These cases are the
// ways that promise could break.

function submission(id: string, capturedAt: string, reportDate = '2026-11-27'): ReportSubmission {
  return {
    id,
    projectId: 'p1',
    reportDate,
    capturedAt,
    weather: null,
    safetyTopic: null,
    onTrack: true,
    varianceReason: null,
    notes: null,
    tomorrowPlan: [],
    location: null,
    crew: [],
    activities: [],
    newBlockers: [],
    closedBlockerIds: [],
  }
}

const OWNER = 'ana'

function entry(id: string, capturedAt: string, overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    ownerId: OWNER,
    submission: submission(id, capturedAt),
    media: [],
    stage: SyncStage.PENDING,
    lastError: null,
    ...overrides,
  }
}

function memoryStore(entries: OutboxEntry[], blobs: Record<string, Blob> = {}) {
  const byId = new Map(entries.map((item) => [item.submission.id, structuredClone(item)]))
  const files = new Map(Object.entries(blobs))

  const store: OutboxStore = {
    list: async () => [...byId.values()].map((item) => structuredClone(item)),
    save: async (item) => void byId.set(item.submission.id, structuredClone(item)),
    update: async (id, change) => {
      const item = byId.get(id)
      if (!item) return
      const changed = structuredClone(item)
      change(changed)
      byId.set(id, structuredClone(changed))
    },
    remove: async (id) => void byId.delete(id),
    readBlob: async (id) => files.get(id) ?? null,
    removeBlob: async (id) => void files.delete(id),
  }

  return { store, get: (id: string) => byId.get(id), files }
}

const REVIEWED_OUTCOME: ReviewOutcome = {
  status: ReviewStatus.REVIEWED,
  covered: [ChecklistItem.ATTENDANCE],
  missing: [ChecklistItem.OVERTIME],
  prompt: null,
  inaudible: false,
  unusablePhotoIds: [],
  summary: [],
  plan: [],
  tomorrowPlan: [],
}

function gateway(overrides: Partial<ReportsGateway> = {}): ReportsGateway {
  return {
    submit: vi.fn(async () => {}),
    uploadMedia: vi.fn(async () => {}),
    review: vi.fn(async () => REVIEWED_OUTCOME),
    publish: vi.fn(async () => {}),
    ...overrides,
  }
}

// ─── Reports still being recorded ────────────────────────────────────────────

const NOW = new Date('2026-11-27T21:00:00.000Z')

function minutesBeforeNow(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString()
}

/** Typed instead of said: enough for the report to be reviewed. */
const SAID = 'Hoy éramos 4 de Solé.'

function voiceNote(id: string, uploaded = false): OutboxMedia {
  return { id, kind: MediaKind.AUDIO, mime: 'audio/webm', uploaded }
}

/** A voice report the resident has not sent yet: the last capture was `minutesAgo` before NOW. */
function recording(
  id: string,
  minutesAgo: number,
  overrides: Partial<OutboxEntry> = {},
): OutboxEntry {
  return entry(id, minutesBeforeNow(minutesAgo), {
    capturing: true,
    lastCaptureAt: minutesBeforeNow(minutesAgo),
    residentText: null,
    needsReview: true,
    review: null,
    ...overrides,
  })
}

/** What the phone does when the resident records once more: see `useOutbox().addCapture`. */
async function captureAgain(
  outbox: ReturnType<typeof memoryStore>,
  id: string,
  media: OutboxMedia,
): Promise<void> {
  outbox.files.set(media.id, new Blob([media.id]))
  await outbox.store.update(id, (item) => {
    item.media.push(media)
    noteCapture(item, NOW)
  })
}

describe('syncOutbox', () => {
  it('saves the report, uploads its files, then posts it — in that order', async () => {
    const calls: string[] = []
    const { store, get, files } = memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          media: [{ id: 'm1', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false }],
        }),
      ],
      { m1: new Blob(['x']) },
    )

    const result = await syncOutbox(
      store,
      gateway({
        submit: async () => void calls.push('submit'),
        uploadMedia: async (_id, media) => void calls.push(`upload:${media.id}`),
        review: async () => {
          calls.push('review')
          return REVIEWED_OUTCOME
        },
        publish: async () => void calls.push('publish'),
      }),
      OWNER,
    )

    // A report saved before voice reports existed is finished, and is not reviewed.
    expect(calls).toEqual(['submit', 'upload:m1', 'publish'])
    expect(result).toEqual({
      sent: 1,
      rejected: 0,
      blocked: 0,
      unpublished: 0,
      held: 0,
      stoppedBy: null,
    })
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
    // The photo is on the server now; keeping a second copy would fill the phone.
    expect(files.has('m1')).toBe(false)
  })

  it('sends the oldest report first so the thread reads in order', async () => {
    const order: string[] = []
    const { store } = memoryStore([
      entry('late', '2026-11-27T21:30:00.000Z'),
      entry('early', '2026-11-27T12:00:00.000Z'),
    ])

    await syncOutbox(store, gateway({ submit: async (item) => void order.push(item.id) }), OWNER)

    expect(order).toEqual(['early', 'late'])
  })

  it('keeps everything queued when the connection drops, and stops trying', async () => {
    const { store, get } = memoryStore([
      entry('r1', '2026-11-27T12:00:00.000Z'),
      entry('r2', '2026-11-27T17:00:00.000Z'),
    ])
    const submit = vi.fn(async () => {
      throw new AppError('NETWORK')
    })

    const result = await syncOutbox(store, gateway({ submit }), OWNER)

    expect(result).toEqual({
      sent: 0,
      rejected: 0,
      blocked: 0,
      unpublished: 0,
      held: 0,
      stoppedBy: 'NETWORK',
    })
    // One attempt, not one per report: with no signal the rest would fail too,
    // and each try costs battery.
    expect(submit).toHaveBeenCalledTimes(1)
    expect(get('r1')?.stage).toBe(SyncStage.PENDING)
    expect(get('r2')?.stage).toBe(SyncStage.PENDING)
  })

  it('resumes at the step that failed instead of sending the report again', async () => {
    const { store, get } = memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          media: [
            { id: 'm1', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
            { id: 'm2', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
          ],
        }),
      ],
      { m1: new Blob(['1']), m2: new Blob(['2']) },
    )

    // First run: the signal dies on the second photo.
    const firstUploads: string[] = []
    const first = gateway({
      uploadMedia: async (_id, media) => {
        if (media.id === 'm2') throw new AppError('NETWORK')
        firstUploads.push(media.id)
      },
    })
    await syncOutbox(store, first, OWNER)

    expect(get('r1')?.stage).toBe(SyncStage.SAVED)
    expect(firstUploads).toEqual(['m1'])

    // Second run: only what is still missing goes out.
    const secondUploads: string[] = []
    const second = gateway({
      uploadMedia: async (_id, media) => void secondUploads.push(media.id),
    })
    const result = await syncOutbox(store, second, OWNER)

    expect(second.submit).not.toHaveBeenCalled()
    expect(secondUploads).toEqual(['m2'])
    expect(result.sent).toBe(1)
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })

  it('waits for a new sign-in instead of discarding reports when the session expired', async () => {
    const { store, get } = memoryStore([entry('r1', '2026-11-27T12:00:00.000Z')])

    const result = await syncOutbox(
      store,
      gateway({
        submit: async () => {
          throw new AppError('UNAUTHORIZED')
        },
      }),
      OWNER,
    )

    expect(result.stoppedBy).toBe('UNAUTHORIZED')
    expect(get('r1')?.stage).toBe(SyncStage.PENDING)
  })

  it('sets a refused report aside and keeps sending the rest', async () => {
    // One report the server will never accept must not hold the queue hostage.
    const { store, get } = memoryStore([
      entry('bad', '2026-11-27T12:00:00.000Z'),
      entry('good', '2026-11-27T17:00:00.000Z'),
    ])

    const result = await syncOutbox(
      store,
      gateway({
        submit: async (item) => {
          if (item.id === 'bad') throw new AppError('BAD_REQUEST', 'El reporte no es válido.')
        },
      }),
      OWNER,
    )

    expect(result).toEqual({
      sent: 1,
      rejected: 1,
      blocked: 0,
      unpublished: 0,
      held: 0,
      stoppedBy: null,
    })
    expect(get('bad')).toMatchObject({
      stage: SyncStage.REJECTED,
      lastError: 'El reporte no es válido.',
    })
    expect(get('good')?.stage).toBe(SyncStage.DONE)
  })

  it('a refused access keeps the report queued and lets the rest through', async () => {
    const { store, get } = memoryStore([
      entry('blocked', '2026-11-27T12:00:00.000Z'),
      entry('good', '2026-11-27T17:00:00.000Z'),
    ])

    const result = await syncOutbox(
      store,
      gateway({
        submit: async (item) => {
          if (item.id === 'blocked') throw new AppError('FORBIDDEN', 'No tienes acceso.')
        },
      }),
      OWNER,
    )

    expect(result).toEqual({
      sent: 1,
      rejected: 0,
      blocked: 1,
      unpublished: 0,
      held: 0,
      stoppedBy: null,
    })
    expect(get('blocked')).toMatchObject({
      stage: SyncStage.PENDING,
      accessRefused: true,
      lastError: 'No tienes acceso.',
    })
    expect(get('good')?.stage).toBe(SyncStage.DONE)
  })

  it('a file refused after the report was saved rejects it and keeps the file', async () => {
    // Past the days a report accepts changes, the server answers FORBIDDEN too:
    // that is not "no access yet", and must not be retried forever.
    const { store, get, files } = memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          stage: SyncStage.SAVED,
          media: [{ id: 'm1', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false }],
        }),
      ],
      { m1: new Blob(['x']) },
    )

    const result = await syncOutbox(
      store,
      gateway({
        uploadMedia: async () => {
          throw new AppError('FORBIDDEN', 'Ya pasó el plazo.')
        },
      }),
      OWNER,
    )

    expect(result).toMatchObject({ rejected: 1, blocked: 0 })
    expect(get('r1')).toMatchObject({ stage: SyncStage.REJECTED, lastError: 'Ya pasó el plazo.' })
    expect(get('r1')?.accessRefused).toBeUndefined()
    expect(get('r1')?.media[0]).toMatchObject({ uploaded: false })
    expect(files.has('m1')).toBe(true)
  })

  it('a review refused after the report was saved rejects it', async () => {
    const { store, get } = memoryStore([
      recording('r1', 60, { stage: SyncStage.SAVED, residentText: SAID }),
    ])

    const result = await syncOutbox(
      store,
      gateway({
        review: async () => {
          throw new AppError('FORBIDDEN', 'Ya pasó el plazo.')
        },
      }),
      OWNER,
      NOW,
    )

    expect(result).toMatchObject({ rejected: 1, blocked: 0 })
    expect(get('r1')?.stage).toBe(SyncStage.REJECTED)
  })

  it('retrying after a partial upload sends only the files not yet uploaded', async () => {
    const { store, get } = memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          stage: SyncStage.SAVED,
          media: [
            { id: 'done', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: true },
            { id: 'left', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
          ],
        }),
      ],
      { left: new Blob(['x']) },
    )
    await syncOutbox(
      store,
      gateway({
        uploadMedia: async () => {
          throw new AppError('FORBIDDEN', 'Ya pasó el plazo.')
        },
      }),
      OWNER,
    )
    await store.update('r1', retryEntry)

    const uploaded: string[] = []
    const result = await syncOutbox(
      store,
      gateway({ uploadMedia: async (_id, media) => void uploaded.push(media.id) }),
      OWNER,
    )

    expect(uploaded).toEqual(['left'])
    expect(result.sent).toBe(1)
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })

  it('access granted later clears the mark', async () => {
    const { store, get } = memoryStore([entry('r1', '2026-11-27T12:00:00.000Z')])

    await syncOutbox(
      store,
      gateway({
        submit: async () => {
          throw new AppError('FORBIDDEN', 'No tienes acceso.')
        },
      }),
      OWNER,
    )
    expect(get('r1')?.accessRefused).toBe(true)

    const result = await syncOutbox(store, gateway(), OWNER)

    expect(result.sent).toBe(1)
    expect(get('r1')).toMatchObject({ accessRefused: false, stage: SyncStage.DONE })
  })

  it('retrying a rejected report queues it again', () => {
    const rejected = entry('r1', '2026-11-27T12:00:00.000Z', {
      stage: SyncStage.REJECTED,
      lastError: 'El reporte no es válido.',
    })
    retryEntry(rejected)
    expect(rejected).toMatchObject({ stage: SyncStage.PENDING, lastError: null })

    const done = entry('r2', '2026-11-27T12:00:00.000Z', {
      stage: SyncStage.DONE,
      lastError: 'algo',
    })
    retryEntry(done)
    expect(done).toMatchObject({ stage: SyncStage.DONE, lastError: 'algo' })
  })

  it('still delivers the report when the phone lost one of its photos, and says so', async () => {
    const { store, get } = memoryStore([
      entry('r1', '2026-11-27T12:00:00.000Z', {
        media: [{ id: 'gone', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false }],
      }),
    ])
    const sender = gateway()

    const result = await syncOutbox(store, sender, OWNER)

    expect(sender.uploadMedia).not.toHaveBeenCalled()
    expect(result.sent).toBe(1)
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
    // Not taken as sent without a word: the resident is told a file did not go.
    expect(get('r1')?.media[0]).toMatchObject({ uploaded: true, skipped: SkipReason.MISSING })
    const stored = get('r1')
    expect(skippedNotices(stored ? [stored] : [])).toEqual([
      { reportId: 'r1', capturedAt: '2026-11-27T12:00:00.000Z', reasons: [SkipReason.MISSING] },
    ])
  })

  it('skips a file the server refuses and still delivers the report', async () => {
    // A photo that is too big or a type nobody accepts will never go through:
    // it must not cost the resident the whole report.
    const { store, get, files } = memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          media: [
            { id: 'huge', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
            { id: 'fine', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
          ],
        }),
      ],
      { huge: new Blob(['x']), fine: new Blob(['y']) },
    )
    const uploaded: string[] = []

    const result = await syncOutbox(
      store,
      gateway({
        uploadMedia: async (_reportId, media) => {
          if (media.id === 'huge') throw new AppError('BAD_REQUEST', 'La foto pesa demasiado.')
          uploaded.push(media.id)
        },
      }),
      OWNER,
    )

    expect(result).toEqual({
      sent: 1,
      rejected: 0,
      blocked: 0,
      unpublished: 0,
      held: 0,
      stoppedBy: null,
    })
    expect(uploaded).toEqual(['fine'])
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
    expect(get('r1')?.media.find((item) => item.id === 'huge')).toMatchObject({
      uploaded: true,
      skipped: SkipReason.REFUSED,
    })
    expect(files.has('huge')).toBe(false)
  })

  it('still stops when an upload fails because of the connection', async () => {
    const { store, get } = memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          media: [{ id: 'p', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false }],
        }),
      ],
      { p: new Blob(['x']) },
    )

    const result = await syncOutbox(
      store,
      gateway({
        uploadMedia: async () => {
          throw new AppError('NETWORK', 'Sin conexión.')
        },
      }),
      OWNER,
    )

    expect(result.stoppedBy).toBe('NETWORK')
    expect(get('r1')?.media[0]?.uploaded).toBe(false)
  })

  it('does not touch reports that were already sent', async () => {
    const { store } = memoryStore([
      entry('r1', '2026-11-27T12:00:00.000Z', { stage: SyncStage.DONE }),
    ])
    const sender = gateway()

    await syncOutbox(store, sender, OWNER)

    expect(sender.submit).not.toHaveBeenCalled()
    expect(sender.publish).not.toHaveBeenCalled()
  })
})

describe('syncOutbox with files the server refuses', () => {
  function twoPhotos() {
    return memoryStore(
      [
        entry('r1', '2026-11-27T12:00:00.000Z', {
          media: [
            { id: 'a', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
            { id: 'b', kind: MediaKind.PHOTO, mime: 'image/heic', uploaded: false },
          ],
        }),
      ],
      { a: new Blob(['x']), b: new Blob(['y']) },
    )
  }

  it('remembers every skipped file with its cause, whatever fails afterwards', async () => {
    const { store, get } = twoPhotos()

    await syncOutbox(
      store,
      gateway({
        uploadMedia: async (_id, media) => {
          if (media.id === 'a') {
            throw new AppError('BAD_REQUEST', 'Grande.', {
              context: { method: 'POST', url: '/media', httpStatus: 413 },
            })
          }
          throw new AppError('BAD_REQUEST', 'Tipo.', {
            context: { method: 'POST', url: '/media', httpStatus: 415 },
          })
        },
        review: async () => {
          throw new AppError('BAD_REQUEST', 'La revisión falló.')
        },
      }),
      OWNER,
    )

    const media = get('r1')?.media
    expect(media?.find((item) => item.id === 'a')?.skipped).toBe(SkipReason.TOO_LARGE)
    expect(media?.find((item) => item.id === 'b')?.skipped).toBe(SkipReason.UNSUPPORTED)
  })

  it('does not use lastError for a skipped file', async () => {
    const { store, get } = twoPhotos()

    await syncOutbox(
      store,
      gateway({
        uploadMedia: async () => {
          throw new AppError('BAD_REQUEST', 'No.')
        },
      }),
      OWNER,
    )

    expect(get('r1')?.lastError).toBeNull()
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })
})

describe('skippedNotices', () => {
  it('lists the reports that lost a file and were not yet acknowledged', () => {
    const lost = entry('lost', '2026-11-27T12:00:00.000Z', {
      stage: SyncStage.DONE,
      media: [
        {
          id: 'a',
          kind: MediaKind.PHOTO,
          mime: 'image/jpeg',
          uploaded: true,
          skipped: SkipReason.TOO_LARGE,
        },
        {
          id: 'b',
          kind: MediaKind.PHOTO,
          mime: 'image/jpeg',
          uploaded: true,
          skipped: SkipReason.TOO_LARGE,
        },
        { id: 'c', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: true },
      ],
    })
    const clean = entry('clean', '2026-11-27T13:00:00.000Z', {
      media: [{ id: 'd', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: true }],
    })
    const seen = entry('seen', '2026-11-27T14:00:00.000Z', {
      skipsAcknowledged: true,
      media: [
        {
          id: 'e',
          kind: MediaKind.PHOTO,
          mime: 'image/jpeg',
          uploaded: true,
          skipped: SkipReason.REFUSED,
        },
      ],
    })

    const notices = skippedNotices([lost, clean, seen])

    expect(notices).toEqual([
      {
        reportId: 'lost',
        capturedAt: '2026-11-27T12:00:00.000Z',
        reasons: [SkipReason.TOO_LARGE],
      },
    ])
  })

  it('a skipped file is named by its moment and day', () => {
    // 6:52 a. m. in Bogotá: the morning's report, whatever moment the old app called it.
    const lost = entry('lost', '2026-11-30T11:52:00.000Z', {
      stage: SyncStage.DONE,
      media: [
        {
          id: 'a',
          kind: MediaKind.PHOTO,
          mime: 'image/jpeg',
          uploaded: true,
          skipped: SkipReason.TOO_LARGE,
        },
      ],
    })

    const [notice] = skippedNotices([lost])

    expect(reportName(notice!.capturedAt)).toBe('reporte de la mañana del 30 de noviembre')
  })

  it('stops listing a report once the resident dismissed it', () => {
    const lost = entry('lost', '2026-11-27T12:00:00.000Z', {
      media: [
        {
          id: 'a',
          kind: MediaKind.PHOTO,
          mime: 'image/jpeg',
          uploaded: true,
          skipped: SkipReason.UNSUPPORTED,
        },
      ],
    })
    acknowledgeSkips(lost)
    expect(skippedNotices([lost])).toEqual([])
  })
})

describe('syncOutbox over a file that is not a Blob', () => {
  // The native app keeps files on disk and hands the gateway where one is, not a Blob.
  interface FileOnDisk {
    readonly size: number
    readonly path: string
  }

  it('accepts any stored file that knows its size', async () => {
    const byId = new Map([
      [
        'r1',
        entry('r1', '2026-11-27T12:00:00.000Z', {
          media: [
            { id: 'small', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
            { id: 'huge', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
          ],
        }),
      ],
    ])
    const files = new Map<string, FileOnDisk>([
      ['small', { size: 10, path: 'media/small.jpg' }],
      ['huge', { size: MAX_MEDIA_BYTES + 1, path: 'media/huge.jpg' }],
    ])
    const store: OutboxStore<FileOnDisk> = {
      list: async () => [...byId.values()].map((item) => structuredClone(item)),
      save: async (item) => void byId.set(item.submission.id, structuredClone(item)),
      update: async (id, change) => {
        const item = byId.get(id)
        if (item) change(item)
      },
      remove: async (id) => void byId.delete(id),
      readBlob: async (id) => files.get(id) ?? null,
      removeBlob: async (id) => void files.delete(id),
    }
    const uploaded: string[] = []
    const sender: ReportsGateway<FileOnDisk> = {
      ...gateway(),
      uploadMedia: async (_id, _media, file) => {
        // Refused without a status: only the size on the phone can say why.
        if (file.size > MAX_MEDIA_BYTES) throw new AppError('BAD_REQUEST', 'No.')
        uploaded.push(file.path)
      },
    }

    const result = await syncOutbox(store, sender, OWNER)

    expect(uploaded).toEqual(['media/small.jpg'])
    expect(result.sent).toBe(1)
    expect(byId.get('r1')?.media.find((item) => item.id === 'huge')).toMatchObject({
      uploaded: true,
      skipped: SkipReason.TOO_LARGE,
    })
    expect(files.size).toBe(0)
  })
})

describe('syncOutbox on a shared phone', () => {
  it("never sends someone else's reports, and never marks them refused", async () => {
    // A relief resident signs in on the same phone: the server would credit
    // the previous resident's reports to whoever's session sends them.
    const { store, get } = memoryStore([
      entry('mine', '2026-11-27T12:00:00.000Z'),
      entry('theirs', '2026-11-27T13:00:00.000Z', { ownerId: 'beto' }),
    ])
    const sent: string[] = []

    const result = await syncOutbox(
      store,
      gateway({ submit: async (item) => void sent.push(item.id) }),
      OWNER,
    )

    expect(sent).toEqual(['mine'])
    expect(result.sent).toBe(1)
    expect(get('theirs')?.stage).toBe(SyncStage.PENDING)
  })
})

describe('syncOutbox when Discord fails', () => {
  it('keeps the report saved and moves on to the next one', async () => {
    // The report is in the database already; a thread Discord refuses must
    // not hold back every report behind it.
    const { store, get } = memoryStore([
      entry('refused', '2026-11-27T12:00:00.000Z'),
      entry('next', '2026-11-27T17:00:00.000Z'),
    ])

    const result = await syncOutbox(
      store,
      gateway({
        publish: async (id) => {
          if (id === 'refused') throw new AppError('SERVER_ERROR', 'Discord no respondió.')
        },
      }),
      OWNER,
    )

    expect(result).toEqual({
      sent: 1,
      rejected: 0,
      blocked: 0,
      unpublished: 1,
      held: 0,
      stoppedBy: null,
    })
    expect(get('refused')).toMatchObject({
      stage: SyncStage.SAVED,
      lastError: 'Discord no respondió.',
    })
    expect(get('next')?.stage).toBe(SyncStage.DONE)
  })

  it('stops when the connection is what failed', async () => {
    const { store, get } = memoryStore([
      entry('r1', '2026-11-27T12:00:00.000Z'),
      entry('r2', '2026-11-27T17:00:00.000Z'),
    ])

    const result = await syncOutbox(
      store,
      gateway({
        publish: async () => {
          throw new AppError('NETWORK')
        },
      }),
      OWNER,
    )

    expect(result.stoppedBy).toBe('NETWORK')
    expect(get('r2')?.stage).toBe(SyncStage.PENDING)
  })
})

describe('syncOutbox with a report still being recorded', () => {
  it('saves and reviews a report that is still being recorded, but does not post it', async () => {
    const calls: string[] = []
    const { store, get } = memoryStore([recording('r1', 1, { media: [voiceNote('m1')] })], {
      m1: new Blob(['x']),
    })

    const result = await syncOutbox(
      store,
      gateway({
        submit: async () => void calls.push('submit'),
        uploadMedia: async (_id, media) => void calls.push(`upload:${media.id}`),
        review: async () => {
          calls.push('review')
          return REVIEWED_OUTCOME
        },
        publish: async () => void calls.push('publish'),
      }),
      OWNER,
      NOW,
    )

    // The board shows it at once; only the Discord post waits for "Enviar".
    expect(calls).toEqual(['submit', 'upload:m1', 'review'])
    expect(result).toEqual({
      sent: 0,
      rejected: 0,
      blocked: 0,
      unpublished: 0,
      held: 1,
      stoppedBy: null,
    })
    expect(get('r1')).toMatchObject({
      stage: SyncStage.SAVED,
      review: REVIEWED_OUTCOME,
      needsReview: false,
    })
  })

  it('posts it once the resident taps Enviar', async () => {
    const { store, get } = memoryStore([recording('r1', 1, { media: [voiceNote('m1')] })], {
      m1: new Blob(['x']),
    })
    const sender = gateway()

    await syncOutbox(store, sender, OWNER, NOW)
    expect(sender.publish).not.toHaveBeenCalled()

    await store.update('r1', (item) => {
      item.capturing = false
    })
    const result = await syncOutbox(store, sender, OWNER, NOW)

    expect(sender.publish).toHaveBeenCalledTimes(1)
    // Nothing new since the last review: it is not reviewed twice.
    expect(sender.review).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      sent: 1,
      rejected: 0,
      blocked: 0,
      unpublished: 0,
      held: 0,
      stoppedBy: null,
    })
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })

  it('posts a report left half-way after 30 minutes', async () => {
    // Recorded with no signal and the app closed before "Enviar": it goes out
    // the next time the app opens, and only once.
    const { store, get } = memoryStore([recording('r1', 31, { media: [voiceNote('m1')] })], {
      m1: new Blob(['x']),
    })
    const sender = gateway()

    const result = await syncOutbox(store, sender, OWNER, NOW)
    await syncOutbox(store, sender, OWNER, NOW)

    expect(result.sent).toBe(1)
    expect(sender.publish).toHaveBeenCalledTimes(1)
    // Finished now: a new capture starts a new report instead of joining a posted one.
    expect(get('r1')).toMatchObject({ stage: SyncStage.DONE, capturing: false })
  })

  it('does not post a report left half-way before 30 minutes', async () => {
    const { store, get } = memoryStore([recording('r1', 29, { media: [voiceNote('m1')] })], {
      m1: new Blob(['x']),
    })
    const sender = gateway()

    const result = await syncOutbox(store, sender, OWNER, NOW)

    expect(sender.publish).not.toHaveBeenCalled()
    expect(result.held).toBe(1)
    expect(get('r1')?.stage).toBe(SyncStage.SAVED)
  })

  it('does not ask for a review of photos alone: nothing was said yet', async () => {
    // Round 1: a photo taken first got "Te faltó decir…" five points, spoken aloud.
    const photo: OutboxMedia = {
      id: 'f1',
      kind: MediaKind.PHOTO,
      mime: 'image/jpeg',
      uploaded: false,
    }
    const { store, get } = memoryStore([recording('r1', 1, { media: [photo] })], {
      f1: new Blob(['x']),
    })
    const sender = gateway()

    await syncOutbox(store, sender, OWNER, NOW)

    expect(sender.uploadMedia).toHaveBeenCalledTimes(1)
    expect(sender.review).not.toHaveBeenCalled()
    expect(get('r1')).toMatchObject({ review: null, needsReview: false })
  })

  it('reviews the photos together with the first thing said', async () => {
    const photo: OutboxMedia = {
      id: 'f1',
      kind: MediaKind.PHOTO,
      mime: 'image/jpeg',
      uploaded: true,
    }
    const typed = recording('r1', 1, {
      stage: SyncStage.SAVED,
      media: [photo],
      residentText: 'Hoy 4',
    })
    const spoken = recording('r2', 1, {
      stage: SyncStage.SAVED,
      media: [photo, voiceNote('m1', true)],
    })
    const { store } = memoryStore([typed, spoken])
    const sender = gateway()

    await syncOutbox(store, sender, OWNER, NOW)

    expect(sender.review).toHaveBeenCalledTimes(2)
  })

  it('reviews again when something was added after the last review', async () => {
    const calls: string[] = []
    const newer: ReviewOutcome = { ...REVIEWED_OUTCOME, missing: [], prompt: null }
    const { store, get } = memoryStore(
      [
        recording('r1', 1, {
          stage: SyncStage.SAVED,
          media: [voiceNote('m1', true), voiceNote('m2')],
          review: REVIEWED_OUTCOME,
          needsReview: true,
        }),
      ],
      { m2: new Blob(['2']) },
    )

    await syncOutbox(
      store,
      gateway({
        uploadMedia: async (_id, media) => void calls.push(`upload:${media.id}`),
        review: async () => {
          calls.push('review')
          return newer
        },
      }),
      OWNER,
      NOW,
    )

    expect(calls).toEqual(['upload:m2', 'review'])
    expect(get('r1')).toMatchObject({ review: newer, needsReview: false })
  })

  it('a failed review does not hold the report back', async () => {
    // The server reviews it again when it publishes.
    const { store, get } = memoryStore([
      recording('r1', 1, { capturing: false, residentText: SAID }),
    ])
    const sender = gateway({
      review: async () => {
        throw new AppError('SERVER_ERROR', 'La revisión tardó demasiado.')
      },
    })

    const result = await syncOutbox(store, sender, OWNER, NOW)

    expect(sender.publish).toHaveBeenCalledTimes(1)
    expect(result.sent).toBe(1)
    expect(get('r1')).toMatchObject({ stage: SyncStage.DONE, needsReview: true })
  })

  it('keeps a failed review on record and tries it again on the next run', async () => {
    const { store, get } = memoryStore([recording('r1', 1, { residentText: SAID })])

    const result = await syncOutbox(
      store,
      gateway({
        review: async () => {
          throw new AppError('SERVER_ERROR', 'La revisión tardó demasiado.')
        },
      }),
      OWNER,
      NOW,
    )

    expect(result).toEqual({
      sent: 0,
      rejected: 0,
      blocked: 0,
      unpublished: 0,
      held: 1,
      stoppedBy: null,
    })
    expect(get('r1')).toMatchObject({
      stage: SyncStage.SAVED,
      needsReview: true,
      lastError: 'La revisión tardó demasiado.',
    })

    const sender = gateway()
    await syncOutbox(store, sender, OWNER, NOW)

    expect(sender.review).toHaveBeenCalledTimes(1)
    expect(get('r1')).toMatchObject({
      needsReview: false,
      review: REVIEWED_OUTCOME,
      lastError: null,
    })
  })

  it('stops when the review hits a dead connection', async () => {
    const { store, get } = memoryStore([
      recording('r1', 1, { capturing: false, residentText: SAID }),
      entry('r2', NOW.toISOString()),
    ])
    const sender = gateway({
      review: async () => {
        throw new AppError('NETWORK')
      },
    })

    const result = await syncOutbox(store, sender, OWNER, NOW)

    expect(result.stoppedBy).toBe('NETWORK')
    expect(sender.publish).not.toHaveBeenCalled()
    expect(get('r1')).toMatchObject({ stage: SyncStage.SAVED, needsReview: true })
    expect(get('r2')?.stage).toBe(SyncStage.PENDING)
  })

  it('waits for a new sign-in when the session expired during the review', async () => {
    const { store, get } = memoryStore([
      recording('r1', 1, { capturing: false, residentText: SAID }),
    ])

    const result = await syncOutbox(
      store,
      gateway({
        review: async () => {
          throw new AppError('UNAUTHORIZED')
        },
      }),
      OWNER,
      NOW,
    )

    expect(result.stoppedBy).toBe('UNAUTHORIZED')
    expect(get('r1')).toMatchObject({ stage: SyncStage.SAVED, needsReview: true })
  })
})

describe('syncOutbox while the resident keeps recording', () => {
  // A run takes seconds; the resident does not wait for it. Whatever they add
  // meanwhile must survive the run, be reviewed, and reach the thread.

  it('keeps a capture added during a run, and reviews it on the next one', async () => {
    const outbox = memoryStore([recording('r1', 1, { media: [voiceNote('m1')] })], {
      m1: new Blob(['1']),
    })
    const { store, get } = outbox

    // The resident records again while the first note is still uploading.
    await syncOutbox(
      store,
      gateway({ uploadMedia: () => captureAgain(outbox, 'r1', voiceNote('m2')) }),
      OWNER,
      NOW,
    )

    expect(get('r1')?.media).toEqual([voiceNote('m1', true), voiceNote('m2')])
    // The review that ran had not heard the second note.
    expect(get('r1')?.needsReview).toBe(true)

    const uploads: string[] = []
    const sender = gateway({ uploadMedia: async (_id, media) => void uploads.push(media.id) })
    await syncOutbox(store, sender, OWNER, NOW)

    expect(uploads).toEqual(['m2'])
    expect(sender.review).toHaveBeenCalledTimes(1)
    expect(get('r1')?.needsReview).toBe(false)
  })

  it('does not post a report finished while one of its captures was still on its way', async () => {
    const outbox = memoryStore([recording('r1', 1, { media: [voiceNote('m1')] })], {
      m1: new Blob(['1']),
    })
    const { store, get } = outbox

    // One more note, then "Enviar", both while the first note is uploading.
    const first = gateway({
      uploadMedia: async () => {
        await captureAgain(outbox, 'r1', voiceNote('m2'))
        await store.update('r1', (item) => {
          item.capturing = false
        })
      },
    })
    await syncOutbox(store, first, OWNER, NOW)

    // Posting now would leave the second note out of the thread.
    expect(first.publish).not.toHaveBeenCalled()

    const uploads: string[] = []
    const second = gateway({ uploadMedia: async (_id, media) => void uploads.push(media.id) })
    await syncOutbox(store, second, OWNER, NOW)

    expect(uploads).toEqual(['m2'])
    expect(second.publish).toHaveBeenCalledTimes(1)
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })

  it('does not lose a capture that arrives while a report left half-way is being posted', async () => {
    const outbox = memoryStore([
      recording('r1', 31, {
        stage: SyncStage.SAVED,
        media: [voiceNote('m1', true)],
        needsReview: false,
        review: REVIEWED_OUTCOME,
      }),
    ])
    const { store, get } = outbox

    await syncOutbox(
      store,
      gateway({ publish: () => captureAgain(outbox, 'r1', voiceNote('m2')) }),
      OWNER,
      NOW,
    )

    // Not marked as sent: the new note has not gone anywhere yet.
    expect(get('r1')).toMatchObject({ stage: SyncStage.SAVED, needsReview: true })

    const uploads: string[] = []
    const sender = gateway({ uploadMedia: async (_id, media) => void uploads.push(media.id) })
    await syncOutbox(store, sender, OWNER, NOW)

    expect(uploads).toEqual(['m2'])
    expect(sender.review).toHaveBeenCalledTimes(1)
  })
})

describe('noteCapture', () => {
  it('starts the half hour over and asks for a new review', () => {
    const item = recording('r1', 20, { needsReview: false, review: REVIEWED_OUTCOME })

    noteCapture(item, NOW)

    expect(item).toMatchObject({ needsReview: true, lastCaptureAt: NOW.toISOString() })
  })

  it('puts a posted report back in the queue when a capture reaches it late', () => {
    // The post went out while the screen still showed the report as open.
    const item = recording('r1', 40, { stage: SyncStage.DONE, capturing: false })

    noteCapture(item, NOW)

    expect(item.stage).toBe(SyncStage.SAVED)
  })
})

describe('pruneOutbox', () => {
  it('drops old sent reports but never one that has not been sent', async () => {
    const old = (id: string, stage: SyncStage): OutboxEntry => ({
      ...entry(id, '2026-11-01T12:00:00.000Z', { stage }),
      submission: submission(id, '2026-11-01T12:00:00.000Z', '2026-11-01'),
    })
    const { store, get } = memoryStore([
      old('sent-old', SyncStage.DONE),
      old('unsent-old', SyncStage.PENDING),
      entry('sent-recent', '2026-11-27T12:00:00.000Z', { stage: SyncStage.DONE }),
    ])

    await pruneOutbox(store, '2026-11-28')

    expect(get('sent-old')).toBeUndefined()
    expect(get('unsent-old')).toBeDefined()
    expect(get('sent-recent')).toBeDefined()
  })
})

describe('syncOutbox when a request never gets an answer', () => {
  // The real gateway over a `fetch` that answers everything but one call, which
  // stays silent until its time limit aborts it.
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function serverSilentOn(silentPath: string) {
    return vi.fn(
      (url: string, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          if (!url.endsWith(silentPath)) return resolve(Response.json({ status: 'revisado' }))
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
        }),
    )
  }

  async function runThroughTimeouts(run: Promise<unknown>): Promise<void> {
    await vi.advanceTimersByTimeAsync(400_000)
    await run
  }

  it('keeps a report whose first request timed out, and sends it on the next run', async () => {
    vi.useFakeTimers()
    const { store, get } = memoryStore([entry('r1', NOW.toISOString())])
    vi.stubGlobal('fetch', serverSilentOn('/reports'))

    const first = syncOutbox(store, createOutboxGateway(), OWNER, NOW)
    await runThroughTimeouts(first)

    expect(await first).toMatchObject({ stoppedBy: 'NETWORK', rejected: 0, sent: 0 })
    expect(get('r1')).toMatchObject({ stage: SyncStage.PENDING })

    vi.stubGlobal('fetch', serverSilentOn('/never'))
    expect(await syncOutbox(store, createOutboxGateway(), OWNER, NOW)).toMatchObject({ sent: 1 })
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })

  it('keeps a file whose upload timed out, and uploads it on the next run', async () => {
    vi.useFakeTimers()
    const photo: OutboxMedia = {
      id: 'm1',
      kind: MediaKind.PHOTO,
      mime: 'image/jpeg',
      uploaded: false,
    }
    const { store, get, files } = memoryStore(
      [entry('r1', NOW.toISOString(), { media: [photo] })],
      { m1: new Blob(['x']) },
    )
    vi.stubGlobal('fetch', serverSilentOn('/media'))

    const first = syncOutbox(store, createOutboxGateway(), OWNER, NOW)
    await runThroughTimeouts(first)

    expect(await first).toMatchObject({ stoppedBy: 'NETWORK', rejected: 0 })
    expect(get('r1')).toMatchObject({ stage: SyncStage.SAVED })
    expect(get('r1')?.media[0]).toMatchObject({ uploaded: false })
    expect(get('r1')?.media[0]?.skipped).toBeUndefined()
    expect(files.has('m1')).toBe(true)

    vi.stubGlobal('fetch', serverSilentOn('/never'))
    expect(await syncOutbox(store, createOutboxGateway(), OWNER, NOW)).toMatchObject({ sent: 1 })
    expect(get('r1')?.media[0]).toMatchObject({ uploaded: true })
    expect(files.has('m1')).toBe(false)
  })

  it('posts a report whose review timed out, and reviews it again next time it is asked', async () => {
    vi.useFakeTimers()
    const { store, get } = memoryStore([
      recording('r1', 1, { capturing: false, residentText: SAID }),
    ])
    vi.stubGlobal('fetch', serverSilentOn('/review'))

    const first = syncOutbox(store, createOutboxGateway(), OWNER, NOW)
    await runThroughTimeouts(first)

    // The review is not needed to post: it does not stop the queue or reject the report.
    expect(await first).toMatchObject({ sent: 1, rejected: 0, stoppedBy: null })
    expect(get('r1')).toMatchObject({ stage: SyncStage.DONE, needsReview: true })
  })

  it('keeps a report whose post timed out, and posts it on the next run', async () => {
    vi.useFakeTimers()
    const { store, get } = memoryStore([
      recording('r1', 1, { capturing: false, residentText: SAID }),
    ])
    vi.stubGlobal('fetch', serverSilentOn('/publish'))

    const first = syncOutbox(store, createOutboxGateway(), OWNER, NOW)
    await runThroughTimeouts(first)

    expect(await first).toMatchObject({ stoppedBy: 'NETWORK', rejected: 0, sent: 0 })
    expect(get('r1')).toMatchObject({ stage: SyncStage.SAVED })

    vi.stubGlobal('fetch', serverSilentOn('/never'))
    expect(await syncOutbox(store, createOutboxGateway(), OWNER, NOW)).toMatchObject({ sent: 1 })
    expect(get('r1')?.stage).toBe(SyncStage.DONE)
  })
})

describe('fileStorageOf', () => {
  const full = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  /** What WebKit says when a private tab refuses a file. */
  const refused = () => new DOMException('Error preparing Blob/File data', 'UnknownError')

  it('keeps files when both probe writes went through', () => {
    expect(fileStorageOf({ textKept: true, fileKept: true, fileError: undefined })).toBe(
      FileStorage.KEEPS,
    )
  })

  it('reads text kept and a file refused for another reason as a browser that keeps no files', () => {
    expect(fileStorageOf({ textKept: true, fileKept: false, fileError: refused() })).toBe(
      FileStorage.NO_FILES,
    )
    // Safari's private tab gives no error at all; the store turns that into a plain one.
    expect(
      fileStorageOf({
        textKept: true,
        fileKept: false,
        fileError: new Error('IndexedDB refused the write.'),
      }),
    ).toBe(FileStorage.NO_FILES)
  })

  it('reads a phone out of space as full, never as a browser without files', () => {
    expect(fileStorageOf({ textKept: true, fileKept: false, fileError: full() })).toBe(
      FileStorage.FULL,
    )
    expect(
      fileStorageOf({
        textKept: true,
        fileKept: false,
        fileError: new Error('Could not save', { cause: full() }),
      }),
    ).toBe(FileStorage.FULL)
  })

  it('reads storage that refuses even a bit of text as full or failing', () => {
    expect(fileStorageOf({ textKept: false, fileKept: false, fileError: refused() })).toBe(
      FileStorage.FULL,
    )
  })
})
