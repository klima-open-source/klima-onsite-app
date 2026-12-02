import type { UsageRecord } from './events'
import type { OutboxEntry } from '~/features/reports/outbox'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { InstallMode } from '~/features/install/types'
import { ChecklistItem } from '~/features/reports/checklist'
import { SyncStage } from '~/features/reports/outbox'
import { ReviewStatus } from '~/features/reports/review'
import { MediaKind, ReportMoment } from '~/features/reports/types'
import { Platform } from '~/features/usage/types'
import {
  enqueueUsage,
  isNewOpening,
  noticeAckProps,
  OPENING_GAP_MS,
  platformOf,
  reportSentProps,
  reviewShownProps,
  sendQueuedUsage,
  splitUsageBatch,
  USAGE_QUEUE_MAX,
  UsageEvent,
  UsageEventSchema,
} from './events'

// What the phone records of how the app is used, and what the server lets
// through. The promise these cases keep: nothing a resident said or typed ever
// leaves the phone, and one bad event never costs the rest of its batch.

const NOW = new Date('2026-11-30T15:00:00.000Z')
const MAGANGUE = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function event(n: number, overrides: Partial<Record<keyof UsageRecord, unknown>> = {}): unknown {
  return {
    id: id(n),
    sessionId: id(9_999),
    name: UsageEvent.AUDIO_RECORDED,
    props: { moment: ReportMoment.AFTERNOON, seconds: 42, endedByTap: true },
    occurredAt: new Date(NOW.getTime() - 60_000).toISOString(),
    platform: Platform.ANDROID,
    standalone: true,
    appVersion: 'abc1234',
    ...overrides,
  }
}

const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 13; SM-A145M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  // iPadOS asks for desktop sites by default: its Safari says it is a Mac.
  ipadAsMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

describe('enqueueUsage', () => {
  it('appends in order', () => {
    expect(enqueueUsage([event(1)], event(2))).toEqual([event(1), event(2)])
  })

  it('keeps the newest 500, dropping the oldest', () => {
    const full = Array.from({ length: USAGE_QUEUE_MAX }, (_, n) => event(n))
    const next = enqueueUsage(full, event(USAGE_QUEUE_MAX))
    expect(USAGE_QUEUE_MAX).toBe(500)
    expect(next).toHaveLength(USAGE_QUEUE_MAX)
    expect(next[0]).toEqual(event(1))
    expect(next.at(-1)).toEqual(event(USAGE_QUEUE_MAX))
  })
})

describe('platformOf', () => {
  it('tells an Android phone', () => {
    expect(platformOf(UA.androidChrome, 5)).toBe(Platform.ANDROID)
  })

  it('tells an iPhone', () => {
    expect(platformOf(UA.iphoneSafari, 5)).toBe(Platform.IOS)
  })

  it('counts an iPad that says it is a Mac as iOS, by its touch screen', () => {
    expect(platformOf(UA.ipadAsMac, 5)).toBe(Platform.IOS)
  })

  it('tells a desktop, a Mac without a touch screen included', () => {
    expect(platformOf(UA.windowsChrome)).toBe(Platform.DESKTOP)
    expect(platformOf(UA.ipadAsMac, 0)).toBe(Platform.DESKTOP)
  })

  it('says other for anything it cannot place', () => {
    expect(platformOf('')).toBe(Platform.OTHER)
    expect(platformOf('curl/8.4.0')).toBe(Platform.OTHER)
  })
})

describe('UsageEventSchema', () => {
  it('takes a well-formed event', () => {
    expect(UsageEventSchema.safeParse(event(1)).success).toBe(true)
  })

  it('records which way the install card offered to install, and only one of those', () => {
    const shown = (mode: unknown) =>
      UsageEventSchema.safeParse(event(1, { name: UsageEvent.INSTALL_SHOWN, props: { mode } }))
    expect(shown(InstallMode.IOS_SAFARI).success).toBe(true)
    expect(shown('cualquier cosa').success).toBe(false)
    expect(
      UsageEventSchema.safeParse(event(1, { name: UsageEvent.INSTALL_SHOWN, props: {} })).success,
    ).toBe(false)
  })

  it('refuses free text in the props, whatever the event', () => {
    const transcript = 'Hoy fundimos 12 pilotes y faltó Carlos de Solé'
    expect(
      UsageEventSchema.safeParse(
        event(1, {
          props: { moment: ReportMoment.AFTERNOON, seconds: 42, endedByTap: true, transcript },
        }),
      ).success,
    ).toBe(false)
    expect(
      UsageEventSchema.safeParse(
        event(2, {
          name: UsageEvent.TEXT_SAVED,
          props: { moment: ReportMoment.MORNING, text: transcript },
        }),
      ).success,
    ).toBe(false)
  })

  it('refuses a value of the wrong kind where a number or a choice goes', () => {
    expect(
      UsageEventSchema.safeParse(
        event(1, { props: { moment: 'Magangué', seconds: 42, endedByTap: true } }),
      ).success,
    ).toBe(false)
    expect(
      UsageEventSchema.safeParse(
        event(2, { name: UsageEvent.ERROR_SHOWN, props: { code: 'No se pudo guardar' } }),
      ).success,
    ).toBe(false)
  })

  it('refuses an event the app does not record', () => {
    expect(UsageEventSchema.safeParse(event(1, { name: 'location' })).success).toBe(false)
  })

  it('checks the props against the event they belong to', () => {
    // Right for REPORT_SENT, wrong for AUDIO_RECORDED.
    expect(UsageEventSchema.safeParse(event(1, { props: { allowed: true } })).success).toBe(false)
    expect(
      UsageEventSchema.safeParse(
        event(2, { name: UsageEvent.LOCATION_CONSENT, props: { allowed: true } }),
      ).success,
    ).toBe(true)
  })
})

describe('splitUsageBatch', () => {
  it('keeps the valid events and counts the ones it leaves out', () => {
    const batch = [
      event(1),
      event(2, { props: { transcript: 'lo que dijo' } }),
      event(3, { name: UsageEvent.APP_OPEN, props: { online: false } }),
      'not an event',
      null,
      event(4, { id: 'not-a-uuid' }),
      // From the future, or older than the phone keeps them: a clock that is off.
      event(5, { occurredAt: new Date(NOW.getTime() + 60 * 60_000).toISOString() }),
      event(6, { occurredAt: new Date(NOW.getTime() - 20 * 24 * 60 * 60_000).toISOString() }),
    ]

    const { valid, dropped } = splitUsageBatch(batch, NOW)

    expect(valid.map((item) => item.id)).toEqual([id(1), id(3)])
    expect(dropped).toBe(6)
  })

  it('drops nothing from a clean batch', () => {
    expect(splitUsageBatch([event(1), event(2)], NOW)).toEqual({
      valid: [event(1), event(2)],
      dropped: 0,
    })
  })
})

describe('sendQueuedUsage', () => {
  /** The phone's queue, and a server that takes every batch. */
  function phone(queue: unknown[]) {
    const stored = { queue }
    const batches: string[][] = []
    const port = {
      read: () => stored.queue,
      write: (next: unknown[]) => void (stored.queue = next),
      send: vi.fn(async (batch: UsageRecord[]) => void batches.push(batch.map((item) => item.id))),
      stillOwner: () => true,
    }
    return { stored, batches, port }
  }

  it('sends the queue in batches of 100, oldest first, and empties it', async () => {
    const { stored, batches, port } = phone(Array.from({ length: 250 }, (_, n) => event(n)))

    await sendQueuedUsage(port)

    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 50])
    expect(batches[0]![0]).toBe(id(0))
    expect(stored.queue).toEqual([])
  })

  it('stops before the next batch once someone else is signed in', async () => {
    const { stored, batches, port } = phone(Array.from({ length: 150 }, (_, n) => event(n)))
    let owner = true
    port.stillOwner = () => owner
    port.send.mockImplementation(async (batch) => {
      batches.push(batch.map((item) => item.id))
      owner = false
    })

    await sendQueuedUsage(port)

    expect(batches).toHaveLength(1)
    expect(stored.queue).toHaveLength(50)
  })

  it('keeps what was recorded while a batch was on its way', async () => {
    const { stored, port } = phone([event(1)])
    port.send.mockImplementationOnce(async () => {
      stored.queue = [...stored.queue, event(2)]
    })

    await sendQueuedUsage(port)

    expect(port.send).toHaveBeenCalledTimes(2)
    expect(stored.queue).toEqual([])
  })

  it('lets go of what the server could never take, instead of sending it forever', async () => {
    const { stored, batches, port } = phone(['garbage', event(1, { name: 'transcript' }), event(2)])

    await sendQueuedUsage(port)

    expect(batches).toEqual([[id(2)]])
    expect(stored.queue).toEqual([])
  })

  it('keeps the whole queue when a batch fails', async () => {
    const { stored, port } = phone([event(1), event(2)])
    port.send.mockRejectedValue(new Error('sin señal'))

    await expect(sendQueuedUsage(port)).rejects.toThrow('sin señal')
    expect(stored.queue).toEqual([event(1), event(2)])
  })
})

function sentEntry(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    ownerId: 'ana',
    submission: {
      id: id(500),
      projectId: MAGANGUE,
      reportDate: '2026-11-30',
      // Three and a half minutes before ENVIAR, when its first capture — the 70 s
      // voice note below — began.
      capturedAt: new Date(NOW.getTime() - 210_000).toISOString(),
      weather: null,
      safetyTopic: null,
      onTrack: null,
      varianceReason: null,
      notes: null,
      tomorrowPlan: [],
      location: null,
      crew: [],
      activities: [],
      newBlockers: [],
      closedBlockerIds: [],
    },
    media: [
      { id: id(501), kind: MediaKind.AUDIO, mime: 'audio/webm', uploaded: true, durationS: 70 },
      { id: id(502), kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false },
      { id: id(503), kind: MediaKind.AUDIO, mime: 'audio/webm', uploaded: false, durationS: 20 },
    ],
    stage: SyncStage.SAVED,
    lastError: null,
    capturing: false,
    lastCaptureAt: new Date(NOW.getTime() - 8_000).toISOString(),
    residentText: null,
    needsReview: false,
    review: {
      status: ReviewStatus.REVIEWED,
      covered: [ChecklistItem.DONE, ChecklistItem.PEOPLE],
      missing: [ChecklistItem.BLOCKERS, ChecklistItem.SUPPLIES],
      prompt: null,
      inaudible: false,
      unusablePhotoIds: [],
      summary: [],
      plan: [],
      tomorrowPlan: [],
    },
    ...overrides,
  }
}

describe('reportSentProps', () => {
  it('counts what the report carries, never what it says', () => {
    expect(reportSentProps(sentEntry(), true, NOW)).toEqual({
      // Its first capture began at 9:56 a. m. in Bogotá.
      moment: ReportMoment.MORNING,
      projectId: MAGANGUE,
      audios: 2,
      photos: 1,
      typed: false,
      reviewed: true,
      missing: 2,
      missingPoints: [ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS],
      secondsFromFirstCapture: 210,
      online: true,
    })
  })

  it('counts from when the first capture began: the report carries that instant', () => {
    // A report opened with a photo, or with typed text: the same rule.
    const [audio, photo, second] = sentEntry().media
    const photoFirst = sentEntry({ media: [photo!, audio!, second!] })
    const typed = sentEntry({ residentText: 'Faltó un ayudante de Solé' })
    expect(reportSentProps(photoFirst, true, NOW).secondsFromFirstCapture).toBe(210)
    expect(reportSentProps(typed, true, NOW).secondsFromFirstCapture).toBe(210)
  })

  it('does not count a review that predates the last capture', () => {
    // The resident said what was missing and tapped ENVIAR before the new review came back.
    const stale = sentEntry({ needsReview: true })
    expect(reportSentProps(stale, true, NOW)).toMatchObject({ reviewed: false, missing: 0 })
  })

  it('does not claim anything is missing when the review could not read it', () => {
    const entry = sentEntry({
      residentText: 'Lo escribí porque había mucho ruido',
      review: { ...sentEntry().review!, status: ReviewStatus.UNAVAILABLE },
    })
    expect(reportSentProps(entry, false, NOW)).toMatchObject({
      typed: true,
      reviewed: false,
      missing: 0,
      online: false,
    })
  })

  it('makes an event the server takes', () => {
    const props = reportSentProps(sentEntry(), true, NOW)
    expect(
      UsageEventSchema.safeParse(event(1, { name: UsageEvent.REPORT_SENT, props })).success,
    ).toBe(true)
  })

  it('names the moment of the day the report belongs to, and nothing else', () => {
    const sent = (moment: unknown) =>
      UsageEventSchema.safeParse(
        event(1, {
          name: UsageEvent.REPORT_SENT,
          props: { ...reportSentProps(sentEntry(), true, NOW), moment },
        }),
      ).success
    expect(sent('tarde')).toBe(true)
    expect(sent('madrugada')).toBe(false)
  })
})

describe('reviewShownProps', () => {
  it('says how long the review took after the last capture', () => {
    expect(reviewShownProps(sentEntry(), NOW)).toEqual({
      moment: ReportMoment.MORNING,
      status: ReviewStatus.REVIEWED,
      missing: 2,
      missingPoints: [ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS],
      inaudible: false,
      waitMs: 8_000,
    })
  })

  it('missingPoints is optional and never carries what was said', () => {
    const shown = reviewShownProps(sentEntry(), NOW)!
    const parse = (props: unknown) =>
      UsageEventSchema.safeParse(event(1, { name: UsageEvent.REVIEW_SHOWN, props })).success
    const { missingPoints, ...withoutPoints } = shown
    expect(missingPoints).toEqual([ChecklistItem.SUPPLIES, ChecklistItem.BLOCKERS])
    expect(parse(shown)).toBe(true)
    expect(parse(withoutPoints)).toBe(true)
    expect(parse({ ...shown, missingPoints: ['Faltó un ayudante de Solé'] })).toBe(false)
    expect(parse({ ...shown, said: 'texto' })).toBe(false)
  })

  it('a review stored with the old points only reports the points that still exist', () => {
    const old = sentEntry({
      review: {
        ...sentEntry().review!,
        covered: [],
        // From the outbox of a phone that reviewed under the four old points.
        missing: ['trabajo', 'horas_extra'] as unknown as ChecklistItem[],
      },
    })
    expect(reviewShownProps(old, NOW)?.missingPoints).toEqual([ChecklistItem.DONE])
    expect(reportSentProps(old, true, NOW).missingPoints).toEqual([ChecklistItem.DONE])
  })

  it('has nothing to say before there is a review', () => {
    expect(reviewShownProps(sentEntry({ review: null }), NOW)).toBeNull()
  })
})

describe('isNewOpening', () => {
  const hiddenAt = NOW.getTime()

  it('counts coming back after a while away as a new opening', () => {
    expect(isNewOpening(hiddenAt, hiddenAt + OPENING_GAP_MS)).toBe(true)
  })

  it('does not count a quick trip away — the camera, a glance at WhatsApp', () => {
    expect(isNewOpening(hiddenAt, hiddenAt + 30_000)).toBe(false)
    expect(isNewOpening(hiddenAt, hiddenAt + OPENING_GAP_MS - 1)).toBe(false)
  })

  it('does not count becoming visible without having been hidden', () => {
    expect(isNewOpening(null, hiddenAt)).toBe(false)
  })
})

describe('noticeAckProps', () => {
  it('counts the minutes since the notice went out', () => {
    expect(noticeAckProps(new Date(NOW.getTime() - 95 * 60_000).toISOString(), NOW)).toEqual({
      minutesSinceSent: 95,
    })
  })
})

describe('the database', () => {
  // The table refuses an unknown name, and a refused row would fail the whole
  // batch; every event the app records must be one it accepts.
  const migration = readFileSync(
    new URL('../../../supabase/migrations/20261130030000_usage_events.sql', import.meta.url),
    'utf8',
  )
  const accepted = /name text not null check \(name in \(([^)]*)\)\)/.exec(migration)?.[1] ?? ''

  it('accepts every event the app records, and no other', () => {
    const names = accepted.split(',').map((name) => name.trim().replace(/^'|'$/g, ''))
    expect(names.sort()).toEqual(Object.values(UsageEvent).sort())
  })

  it('accepts every platform the app tells', () => {
    for (const platform of Object.values(Platform)) expect(migration).toContain(`'${platform}'`)
  })
})
