import type { OutboxMedia } from '~/features/reports/outbox'
import type { ReportSubmission } from '~/features/reports/schemas'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeError } from '~/core/errors'
import { ReportsEndpoint, reportReviewPath } from '~/features/reports/endpoints'
import { MediaKind } from '~/features/reports/types'
import {
  createOutboxGateway,
  PUBLISH_REQUEST_TIMEOUT_MS,
  REVIEW_REQUEST_TIMEOUT_MS,
  SUBMIT_REQUEST_TIMEOUT_MS,
  UPLOAD_MAX_TIMEOUT_MS,
  UPLOAD_MIN_TIMEOUT_MS,
  uploadTimeoutMs,
} from './outbox-gateway'

// The gateway is plain `fetch` underneath (it also runs in the service
// worker), so the network is replaced at that level.

/** A request that never gets an answer, as on a server stuck waiting for Claude. */
function silentServer() {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      }),
  )
}

function answeringServer(body: unknown = null) {
  return vi.fn(async (_url: string, _init: RequestInit) =>
    body === null ? new Response(null, { status: 204 }) : Response.json(body),
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('createOutboxGateway().submit', () => {
  it("stamps the phone's clock when it sends", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T16:03:00.000Z'))
    const server = answeringServer()
    vi.stubGlobal('fetch', server)
    const submission = { id: 'r1' } as ReportSubmission

    await createOutboxGateway().submit(submission)

    const [url, init] = server.mock.calls[0] ?? []
    expect(url).toBe(ReportsEndpoint.REPORTS)
    expect(JSON.parse(String(init?.body))).toEqual({
      id: 'r1',
      clientNow: '2026-11-30T16:03:00.000Z',
    })
    // The entry kept in the outbox is the report as written, not as sent.
    expect(submission).toEqual({ id: 'r1' })
  })
})

describe('createOutboxGateway().review', () => {
  it('sends what the resident typed to the report review', async () => {
    const server = answeringServer({ status: 'revisado' })
    vi.stubGlobal('fetch', server)

    await createOutboxGateway().review('r1', 'Hoy fundimos la caja MT2')

    const [url, init] = server.mock.calls[0] ?? []
    expect(url).toBe(reportReviewPath('r1'))
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ residentText: 'Hoy fundimos la caja MT2' })
  })

  it('gives up on a review that takes too long without calling it a lost connection', async () => {
    // A lost connection stops the whole queue; a slow review must not.
    vi.useFakeTimers()
    vi.stubGlobal('fetch', silentServer())

    const review = createOutboxGateway().review('r1', null)
    const failure = expect(review).rejects.toMatchObject({
      code: 'SERVER_ERROR',
      message: 'La revisión tardó demasiado.',
    })
    await vi.advanceTimersByTimeAsync(REVIEW_REQUEST_TIMEOUT_MS)

    await failure
  })

  it('still reports a lost connection as one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    const error = await createOutboxGateway()
      .review('r1', null)
      .then(
        () => null,
        (err: unknown) => normalizeError(err),
      )

    expect(error?.code).toBe('NETWORK')
  })
})

describe('createOutboxGateway().uploadMedia', () => {
  const photo: OutboxMedia = {
    id: 'm1',
    kind: MediaKind.PHOTO,
    mime: 'image/jpeg',
    uploaded: false,
  }

  async function upload(media: OutboxMedia): Promise<FormData> {
    const server = answeringServer()
    vi.stubGlobal('fetch', server)
    await createOutboxGateway().uploadMedia('r1', media, new Blob(['x']))
    const body = server.mock.calls[0]?.[1]?.body
    if (!(body instanceof FormData)) throw new Error('The upload was not a form.')
    return body
  }

  it('says where the photo was taken', async () => {
    const location = { latitude: 4.6, longitude: -74.08, accuracyM: 12 }

    const form = await upload({ ...photo, location })

    expect(JSON.parse(String(form.get('location')))).toEqual(location)
  })

  it('sends no place when the phone had none', async () => {
    const form = await upload({ ...photo, location: null })

    expect(form.has('location')).toBe(false)
  })
})

describe('a request that never gets an answer', () => {
  // No signal and no answer look the same to the outbox: try again later.
  const SUBMISSION = { id: 'r1' } as ReportSubmission
  const FILE: OutboxMedia = { id: 'm1', kind: MediaKind.PHOTO, mime: 'image/jpeg', uploaded: false }

  const calls = [
    {
      name: 'saving the report',
      timeout: SUBMIT_REQUEST_TIMEOUT_MS,
      run: () => createOutboxGateway().submit(SUBMISSION),
    },
    {
      name: 'uploading a file',
      timeout: uploadTimeoutMs(1),
      run: () => createOutboxGateway().uploadMedia('r1', FILE, new Blob(['x'])),
    },
    {
      name: 'posting the report',
      timeout: PUBLISH_REQUEST_TIMEOUT_MS,
      run: () => createOutboxGateway().publish('r1'),
    },
  ]

  it.each(calls)('gives up on $name as a lost connection, never a refusal', async (call) => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', silentServer())

    const failure = call.run().then(
      () => null,
      (err: unknown) => normalizeError(err),
    )
    await vi.advanceTimersByTimeAsync(call.timeout - 1)
    await vi.advanceTimersByTimeAsync(1)

    expect((await failure)?.code).toBe('NETWORK')
  })

  it.each(calls)('still waits for $name until its time is up', async (call) => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', silentServer())

    let settled = false
    const pending = call.run().finally(() => {
      settled = true
    })
    pending.catch(() => {})
    await vi.advanceTimersByTimeAsync(call.timeout - 1)

    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
  })
})

describe('uploadTimeoutMs', () => {
  it('gives a small file the minimum, and a big one more, up to a cap', () => {
    expect(uploadTimeoutMs(10_000)).toBe(UPLOAD_MIN_TIMEOUT_MS)
    expect(uploadTimeoutMs(1024 * 1024)).toBe(584_288)
    expect(uploadTimeoutMs(4 * 1024 * 1024)).toBe(UPLOAD_MAX_TIMEOUT_MS)
    expect(Number.isInteger(uploadTimeoutMs(1_234_567))).toBe(true)
  })

  it('is the limit an upload really has', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', silentServer())
    const file: OutboxMedia = {
      id: 'm1',
      kind: MediaKind.PHOTO,
      mime: 'image/jpeg',
      uploaded: false,
    }
    const blob = new Blob([new Uint8Array(1024 * 1024)])

    let settled = false
    const upload = createOutboxGateway().uploadMedia('r1', file, blob)
    upload.then(
      () => (settled = true),
      () => (settled = true),
    )
    await vi.advanceTimersByTimeAsync(uploadTimeoutMs(blob.size) - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(upload).rejects.toMatchObject({ name: 'FetchError' })
  })
})
