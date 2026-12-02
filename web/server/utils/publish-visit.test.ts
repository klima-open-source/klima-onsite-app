import type { H3Event } from 'h3'
import type * as Discord from '~~/server/utils/discord'
import type * as Robot from '~~/server/utils/reminder-bot'
import type * as VisitReview from '~~/server/utils/visit-review'
import type * as Repository from '~~/server/utils/visits-repository'
import type { VisitForReview, VisitMediaItem, VisitReviewRecord } from '~/features/visits/types'
import { createHash } from 'node:crypto'
import { createFetch, FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { MediaKind } from '~/features/reports/types'
import { extractionJson, VisitMotive, WorkState } from '~/features/visits/extraction'
import { VisitCloseReason } from '~/features/visits/types'
import { apiError } from '~~/server/utils/api-error'
import { messageNonce } from '~~/server/utils/discord'
import { PHOTO_WITH_GPS } from '~~/server/utils/fixtures/photo-with-gps'
import { stripPhotoMetadata } from '~~/server/utils/photo-privacy'
import { publishVisit, publishVisitText, VisitPublishOutcome } from '~~/server/utils/publish-visit'

// How a visit reaches the thread of its farm: one message for the visit, its files below it in
// tens, each recorded as it goes, and nothing posted twice. Discord is a stand-in that does what the
// real one does with a nonce it has already seen — it creates nothing and answers with the message
// it has — and the database is a stand-in that keeps what is recorded. The Discord client's own
// refusals are the real ones.

const repository = vi.hoisted(() => ({
  findVisitForReview: vi.fn<typeof Repository.findVisitForReview>(),
  downloadVisitMedia: vi.fn<typeof Repository.downloadVisitMedia>(),
  recordVisitPost: vi.fn<typeof Repository.recordVisitPost>(),
  recordVisitMediaPosts: vi.fn<typeof Repository.recordVisitMediaPosts>(),
}))
vi.mock('~~/server/utils/visits-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof Repository>()),
  ...repository,
}))

const discord = vi.hoisted(() => ({
  postToThread: vi.fn<typeof Discord.postToThread>(),
  deleteMessage: vi.fn<typeof Discord.deleteMessage>(),
  isDiscordConfigured: vi.fn<typeof Discord.isDiscordConfigured>(),
}))
vi.mock('~~/server/utils/discord', async (importOriginal) => ({
  ...(await importOriginal<typeof Discord>()),
  ...discord,
}))
/** The real Discord client, for a post Discord refuses: it throws exactly what it throws in production. */
const realDiscord = await vi.importActual<typeof Discord>('~~/server/utils/discord')

const review = vi.hoisted(() => ({ ensureVisitReviewed: vi.fn<typeof VisitReview.ensureVisitReviewed>() }))
vi.mock('~~/server/utils/visit-review', () => review)

const robot = vi.hoisted(() => ({
  botSession: vi.fn<typeof Robot.botSession>(),
  endBotSession: vi.fn<typeof Robot.endBotSession>(),
}))
vi.mock('~~/server/utils/reminder-bot', () => robot)

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const VISIT = '3c4d5e6f-7081-4923-ab4c-5d6e7f809102'
const FARM = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const THREAD = '1384510618622758952'
const ROBOT = 'token-del-robot'
const event = { context: {} } as H3Event

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
/** A photo that is already clean: stripping it again changes nothing. */
const CLEAN = stripPhotoMetadata(PHOTO_WITH_GPS) as Uint8Array<ArrayBuffer>
/** A voice note as Android records it: it begins as a WebM does. */
const VOICE = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5])
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0))
const HEIC = new Uint8Array([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii('heic'), 0, 0, 0, 0, ...ascii('GPS-SECRET')])
const PNG = new Uint8Array([0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

const mediaId = (n: number) => `61000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// ─── The stand-in database ───────────────────────────────────────────────────

/** What Storage holds, by file id: what the visit's files really are. */
let stored: Map<string, Uint8Array>
/** The visit as the database gives it to its author. */
let held: VisitForReview
/** Whether the database says the caller is the author. */
let isAuthor: boolean

function file(id: number, kind: MediaKind, bytes: Uint8Array, recorded: Uint8Array = bytes): VisitMediaItem {
  stored.set(mediaId(id), bytes)
  return {
    id: mediaId(id),
    kind,
    storagePath: `${VISIT}/${mediaId(id)}.${kind === MediaKind.PHOTO ? 'jpg' : 'webm'}`,
    mime: kind === MediaKind.PHOTO ? 'image/jpeg' : 'audio/webm',
    contentSha256: sha256(recorded),
    byteSize: recorded.length,
    durationS: kind === MediaKind.AUDIO ? 30 : null,
    capturedAt: `2026-12-01T13:${String(20 + id).padStart(2, '0')}:00.000Z`,
    receivedAt: '2026-12-01T13:50:00.000Z',
    transcript: null,
    transcriptSavedAt: null,
    postedMessageId: null,
  }
}

const photo = (id: number) => file(id, MediaKind.PHOTO, CLEAN)
const note = (id: number, transcript: string | null = null): VisitMediaItem => ({
  ...file(id, MediaKind.AUDIO, VOICE),
  transcript,
  transcriptSavedAt: transcript === null ? null : '2026-12-01T13:55:00.000Z',
})

function reviewRecord(failed: boolean, extraction: Record<string, unknown> | null): VisitReviewRecord {
  return {
    id: '708192a3-b4c5-4d67-8e80-910213243546',
    createdAt: '2026-12-01T15:50:00.000Z',
    failed,
    extraction,
    covered: [],
    removedItems: 0,
    reportedTheft: false,
  }
}

function visit(changes: Partial<VisitForReview> = {}): VisitForReview {
  return {
    visit: { id: VISIT, projectId: FARM, openedAt: '2026-12-01T13:12:00.000Z', technicianName: 'Juan Pérez' },
    closing: { closedAt: '2026-12-01T15:47:00.000Z', reason: VisitCloseReason.TECHNICIAN },
    farm: { id: FARM, code: '0054', name: 'Magangué Occidente', discordThreadId: THREAD },
    review: null,
    goodReview: null,
    text: null,
    textsReceivedAt: null,
    media: [],
    postedMessageId: null,
    ...changes,
  }
}

// ─── The stand-in Discord ────────────────────────────────────────────────────

interface Message {
  id: string
  threadId: string
  key: string
  content: string
  files: string[]
  deleted: boolean
}

let thread: Message[]
/** The nonces Discord has seen: a second post with one gets the first message back. */
let seenNonces: Map<string, string>
/** Whether Discord matches nonces at all: it stops doing so after a few minutes. */
let dedupe: boolean
/** What the next posts do: nothing, or fail before Discord has it, or after (the answer is lost). */
let failures: Array<'before' | 'after' | null>
/** What Discord answers to a post it refuses, by thread. */
let refusals: Map<string, { status: number; body: unknown }>
/** How the database answers when the message is recorded; null keeps the first. */
let recordedElsewhere: string | null

const live = () => thread.filter((message) => !message.deleted)
const texts = () => live().filter((message) => message.files.length === 0)
const withFiles = () => live().filter((message) => message.files.length > 0)

const MISSING_ACCESS = { status: 403, body: { message: 'Missing Access', code: 50001 } }
const UNKNOWN_CHANNEL = { status: 404, body: { message: 'Unknown Channel', code: 10003 } }
const BARE_FORBIDDEN = { status: 403, body: 'Forbidden' }
const DISCORD_DOWN = { status: 500, body: { message: 'Internal Server Error' } }

beforeEach(() => {
  vi.resetAllMocks()
  stored = new Map()
  held = visit()
  isAuthor = true
  thread = []
  seenNonces = new Map()
  dedupe = true
  failures = []
  refusals = new Map()
  recordedElsewhere = null

  repository.findVisitForReview.mockImplementation(async () => {
    if (!isAuthor) throw apiError('FORBIDDEN', 'Solo quien abrió la visita puede revisarla.')
    return structuredClone(held)
  })
  repository.downloadVisitMedia.mockImplementation(async (_event, path) => {
    const id = path.slice(path.lastIndexOf('/') + 1).split('.')[0] ?? ''
    const bytes = stored.get(id)
    if (!bytes) throw Object.assign(new Error('not found'), { statusCode: 404, data: { status: 'NOT_FOUND', message: 'no está' } })
    return new Blob([new Uint8Array(bytes)])
  })
  repository.recordVisitPost.mockImplementation(async (_event, token, _visitId, messageId) => {
    expect(token).toBe(ROBOT)
    held.postedMessageId ??= recordedElsewhere ?? messageId
    return held.postedMessageId
  })
  repository.recordVisitMediaPosts.mockImplementation(async (_event, token, ids, messageId) => {
    expect(token).toBe(ROBOT)
    for (const item of held.media) {
      if (ids.includes(item.id)) item.postedMessageId ??= messageId
    }
  })
  review.ensureVisitReviewed.mockResolvedValue(undefined)
  robot.botSession.mockResolvedValue(ROBOT)
  discord.isDiscordConfigured.mockReturnValue(true)

  discord.postToThread.mockImplementation(async (_event, threadId, content, files, key) => {
    const refusal = refusals.get(threadId)
    if (refusal !== undefined) {
      vi.stubGlobal(
        '$fetch',
        createFetch({
          fetch: async () =>
            new Response(JSON.stringify(refusal.body), {
              status: refusal.status,
              headers: { 'content-type': 'application/json' },
            }),
        }),
      )
      return realDiscord.postToThread(event, threadId, content, files, key)
    }
    const failure = failures.shift() ?? null
    if (failure === 'before') throw new Error('Discord is down')

    const contents = await Promise.all(files.map((item) => item.data.text()))
    // From here to the end of the lookup nothing waits: Discord decides on a nonce in one step.
    const nonce = messageNonce(key)
    const seen = dedupe ? thread.find((message) => message.id === seenNonces.get(nonce)) : undefined
    let message = seen
    if (!message) {
      message = {
        id: String(1400000000000000000n + BigInt(thread.length + 1)),
        threadId,
        key,
        content,
        files: contents,
        deleted: false,
      }
      thread.push(message)
      seenNonces.set(nonce, message.id)
    }
    if (failure === 'after') throw new Error('The connection dropped after Discord posted it')
    return { id: message.id, content: message.content }
  })
  discord.deleteMessage.mockImplementation(async (_event, _threadId, messageId) => {
    const message = thread.find((item) => item.id === messageId)
    if (message) message.deleted = true
  })
})

const FIXED = {
  motivo: { tipo: 'correctivo', texto: 'El inversor 2 no arrancaba' },
  trabajos: [{ descripcion: 'Cambió el fusible del string 4', estado: 'hecho' }],
  novedades: [],
  equipos: [],
  personas: [],
  notas: null,
}

describe('publishVisit', () => {
  it('posts once and records it; a retry gets the same message', async () => {
    held = visit({ goodReview: reviewRecord(false, FIXED) })

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)

    expect(thread).toHaveLength(1)
    expect(thread[0]).toMatchObject({ threadId: THREAD, key: `visit:${VISIT}` })
    expect(thread[0]?.content).toContain('🛠️ **Visita de O&M** · 0054 · Magangué Occidente')
    expect(thread[0]?.content).toContain('**A qué vino:** Correctivo — el inversor 2 no arrancaba')
    expect(thread[0]?.content).toContain('• ✅ Cambió el fusible del string 4')
    expect(held.postedMessageId).toBe(thread[0]?.id)
    expect(repository.recordVisitPost).toHaveBeenCalledWith(event, ROBOT, VISIT, thread[0]?.id)

    // Asked again: it is out already, and nothing more is posted or even read from Claude.
    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.ALREADY_PUBLISHED)
    expect(thread).toHaveLength(1)
    expect(discord.postToThread).toHaveBeenCalledTimes(1)
  })

  it('a crash after Discord has the message and before it is recorded is healed by the retry', async () => {
    failures = ['after']

    await expect(publishVisit(event, VISIT)).rejects.toThrow()
    // Discord has it, the database does not.
    expect(thread).toHaveLength(1)
    expect(held.postedMessageId).toBeNull()

    // The same key gets the same message back, and now it is recorded.
    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)
    expect(texts()).toHaveLength(1)
    expect(held.postedMessageId).toBe(thread[0]?.id)
  })

  it('a crash after Discord has the message, later than Discord matches a nonce, is still one recorded message', async () => {
    failures = ['after']
    await expect(publishVisit(event, VISIT)).rejects.toThrow()
    dedupe = false

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)

    // Without a nonce to match the first one stays in the thread (the same as a resident's report),
    // but the visit has exactly one recorded message and nothing is posted again afterwards.
    expect(held.postedMessageId).toBe(thread[1]?.id)
    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.ALREADY_PUBLISHED)
    expect(thread).toHaveLength(2)
  })

  it('when another publish recorded its message first, this one is the stray and goes', async () => {
    recordedElsewhere = '1400000000000000999'

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)

    expect(discord.deleteMessage).toHaveBeenCalledWith(event, THREAD, thread[0]?.id)
    expect(live()).toHaveLength(0)
    expect(held.postedMessageId).toBe('1400000000000000999')
  })

  it('files go below in tens and are never posted twice', async () => {
    held = visit({ media: Array.from({ length: 23 }, (_, index) => photo(index + 1)) })

    await publishVisit(event, VISIT)

    expect(texts()).toHaveLength(1)
    expect(withFiles().map((message) => message.files.length)).toEqual([10, 10, 3])
    expect(withFiles()[0]?.key).toBe(`visit-media:${held.media.slice(0, 10).map((item) => item.id).join(',')}`)
    expect(withFiles()[0]?.content).toBe('📎 Visita · 8:12 a. m. · Juan Pérez')
    expect(held.media.every((item) => item.postedMessageId !== null)).toBe(true)

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.ALREADY_PUBLISHED)
    expect(withFiles()).toHaveLength(3)
  })

  it('a retry hours later posts only the files that were missing, with their own filenames', async () => {
    held = visit({ media: [photo(1), note(2), photo(3)] })
    // The message and the first batch go; the second batch of a later visit-day never got there: the third file is new.
    await publishVisit(event, VISIT)
    held.media.push(photo(4))
    dedupe = false

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.ALREADY_PUBLISHED)

    expect(texts()).toHaveLength(1)
    expect(withFiles()).toHaveLength(2)
    expect(discord.postToThread.mock.calls.at(-1)?.[3].map((item) => item.filename)).toEqual(['foto-4.jpg'])
    expect(discord.postToThread.mock.calls.at(-2)?.[3].map((item) => item.filename)).toEqual(['foto-1.jpg', 'nota-de-voz-2.webm', 'foto-3.jpg'])
  })

  it('a failure between batches fails the publish, and the retry posts only the batches that are not out', async () => {
    held = visit({ media: Array.from({ length: 23 }, (_, index) => photo(index + 1)) })
    // The visit's message, the first batch, then Discord goes down.
    failures = [null, null, 'before']

    await expect(publishVisit(event, VISIT)).rejects.toThrow()
    expect(withFiles().map((message) => message.files.length)).toEqual([10])
    expect(held.media.filter((item) => item.postedMessageId !== null)).toHaveLength(10)

    await publishVisit(event, VISIT)
    expect(withFiles().map((message) => message.files.length)).toEqual([10, 10, 3])
    const everyFile = withFiles().flatMap((message) => message.files)
    expect(new Set(everyFile.map((content) => content)).size).toBe(1)
    expect(everyFile).toHaveLength(23)
  })

  it('a crash after a batch is in Discord and before it is recorded gets that batch back, not a second one', async () => {
    held = visit({ media: [photo(1), photo(2)] })
    failures = [null, 'after']

    await expect(publishVisit(event, VISIT)).rejects.toThrow()
    expect(withFiles()).toHaveLength(1)
    expect(held.media.every((item) => item.postedMessageId === null)).toBe(true)

    await publishVisit(event, VISIT)
    expect(withFiles()).toHaveLength(1)
    expect(held.media.every((item) => item.postedMessageId !== null)).toBe(true)
  })

  it('without a thread it answers no_channel and the visit stays', async () => {
    held = visit({ farm: { id: FARM, code: '0054', name: 'Magangué Occidente', discordThreadId: null }, media: [photo(1)] })

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.NO_CHANNEL)

    expect(discord.postToThread).not.toHaveBeenCalled()
    expect(repository.recordVisitPost).not.toHaveBeenCalled()
    expect(held.postedMessageId).toBeNull()
    // Nothing to spin on: the same answer again, and the robot was never needed.
    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.NO_CHANNEL)
    expect(robot.botSession).not.toHaveBeenCalled()

    // The thread given later: the next call posts it.
    held.farm.discordThreadId = THREAD
    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)
  })

  it('without a bot token nothing is posted either', async () => {
    discord.isDiscordConfigured.mockReturnValue(false)

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.NO_CHANNEL)
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('a visit to a farm deactivated after the visit still posts to the thread it has', async () => {
    // The database gives the farm's thread whether or not the farm is active (access.sql, block 111).
    held = visit({ goodReview: reviewRecord(false, FIXED) })

    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)
    expect(thread[0]?.threadId).toBe(THREAD)
  })

  it('Claude down publishes the transcript', async () => {
    held = visit({
      review: reviewRecord(true, null),
      media: [note(1, 'Cambié el fusible del string cuatro.'), note(2, 'Faltan tres tornillos.')],
      text: { id: '70000000-0000-4000-8000-000000000001', body: 'Queda pendiente el string 7', writtenAt: '2026-12-01T15:00:00.000Z', receivedAt: '2026-12-01T15:00:01.000Z' },
    })

    await publishVisit(event, VISIT)

    expect(texts()[0]?.content.split('\n').slice(2)).toEqual([
      '🎙️ Cambié el fusible del string cuatro.',
      '🎙️ Faltan tres tornillos.',
      '📝 Queda pendiente el string 7',
    ])
  })

  it('posts from the last review that did not fail, never from the last one', async () => {
    held = visit({
      review: reviewRecord(true, null),
      goodReview: reviewRecord(false, FIXED),
      media: [note(1, 'Algo que dijo después.')],
    })

    await publishVisit(event, VISIT)

    expect(texts()[0]?.content).toContain('• ✅ Cambió el fusible del string 4')
    expect(texts()[0]?.content).not.toContain('Algo que dijo después.')
  })

  it('a visit with nothing in it is posted saying Sin reporte, and one with only photos says nothing of a report', async () => {
    await publishVisit(event, VISIT)
    expect(texts()[0]?.content.split('\n').slice(2)).toEqual(['Sin reporte.'])

    held = visit({ media: [photo(1)] })
    thread = []
    seenNonces.clear()
    await publishVisit(event, VISIT)
    expect(texts()[0]?.content.split('\n')).toHaveLength(2)
    expect(withFiles()).toHaveLength(1)
  })

  it('an open visit is not published', async () => {
    held = visit({ closing: null, media: [photo(1)] })

    await expect(publishVisit(event, VISIT)).rejects.toMatchObject({
      statusCode: 409,
      data: { message: 'Cierra la visita antes de publicarla.' },
    })

    expect(review.ensureVisitReviewed).not.toHaveBeenCalled()
    expect(discord.postToThread).not.toHaveBeenCalled()
    expect(robot.botSession).not.toHaveBeenCalled()
  })

  it('only its author publishes it: nothing is read from Claude, posted or signed in for anyone else', async () => {
    isAuthor = false

    // In words of publishing, not of the review the database's refusal is worded for.
    await expect(publishVisit(event, VISIT)).rejects.toMatchObject({
      statusCode: 403,
      data: { message: 'Solo quien abrió la visita puede publicarla.' },
    })

    expect(review.ensureVisitReviewed).not.toHaveBeenCalled()
    expect(discord.postToThread).not.toHaveBeenCalled()
    expect(robot.botSession).not.toHaveBeenCalled()
  })

  describe('the files', () => {
    it('a photo that still carries metadata, or was swapped after it was recorded, is not posted; the rest of the visit is', async () => {
      const swapped = new Uint8Array([...CLEAN.slice(0, -2), 0xff, 0xd9, 0x00])
      held = visit({
        media: [
          photo(1),
          // Written straight into Storage past the server's strip, and recorded with its own hash.
          file(2, MediaKind.PHOTO, PHOTO_WITH_GPS),
          // What the server stored was this; what Storage holds now is not.
          file(3, MediaKind.PHOTO, swapped, CLEAN),
          // Not a photo at all, though its hash matches its row.
          file(4, MediaKind.PHOTO, new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x30, 1, 2, 3])),
          note(5),
          // An audio is posted as it is stored, as long as it is what was recorded.
          file(6, MediaKind.AUDIO, new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9]), VOICE),
        ],
      })

      await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)

      expect(withFiles()).toHaveLength(1)
      expect(discord.postToThread.mock.calls.at(-1)?.[3].map((item) => item.filename)).toEqual(['foto-1.jpg', 'nota-de-voz-5.webm'])
      expect(held.media.map((item) => item.postedMessageId !== null)).toEqual([true, false, false, false, true, false])

      // Each one left out is logged for audit by its id and size, never by what is in it.
      const logged = vi.mocked(logger.error).mock.calls.map(([scope, err]) => [scope, String((err as Error).message)])
      expect(logged).toHaveLength(4)
      for (const [scope] of logged) expect(scope).toBe('visits')
      expect(logged[0]?.[1]).toContain(`media ${mediaId(2)}`)
      expect(logged[0]?.[1]).toContain(`${PHOTO_WITH_GPS.length} bytes`)
      expect(logged[0]?.[1]).toContain('still carries metadata')
      expect(logged[1]?.[1]).toContain('hash is not the one the server recorded')
      expect(logged[2]?.[1]).toContain('cannot be read as a photo')
      expect(logged.join(' ')).not.toMatch(/Samsung|SM-A546E|latitude/i)
    })

    it('what is posted of a photo is what was verified: its bytes after the strip', async () => {
      held = visit({ media: [photo(1)] })

      await publishVisit(event, VISIT)

      const [posted] = discord.postToThread.mock.calls.at(-1)?.[3] ?? []
      expect(new Uint8Array(await (posted?.data as Blob).arrayBuffer())).toEqual(new Uint8Array(CLEAN))
    })

    it('a file that is gone is left out and logged; one that cannot be read now fails the publish after the rest went', async () => {
      held = visit({ media: [photo(1), photo(2), photo(3)] })
      stored.delete(mediaId(2))

      await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)
      expect(held.media.map((item) => item.postedMessageId !== null)).toEqual([true, false, true])

      // A Storage that fails is a try again: the others are posted first.
      held = visit({ media: [photo(1), photo(2), photo(3)] })
      thread = []
      seenNonces.clear()
      repository.downloadVisitMedia.mockImplementation(async (_event, path) => {
        if (path.includes(mediaId(2))) throw new Error('Storage is down')
        return new Blob([CLEAN])
      })
      await expect(publishVisit(event, VISIT)).rejects.toThrow('Storage is down')
      expect(held.media.map((item) => item.postedMessageId !== null)).toEqual([true, false, true])

      // The retry posts only the one that is missing.
      repository.downloadVisitMedia.mockImplementation(async () => new Blob([CLEAN]))
      await publishVisit(event, VISIT)
      expect(discord.postToThread.mock.calls.at(-1)?.[3].map((item) => item.filename)).toEqual(['foto-2.jpg'])
      expect(held.media.every((item) => item.postedMessageId !== null)).toBe(true)
    })

    it('a JPEG recorded as a voice note is not posted, however its row says it is one', async () => {
      const asAudio = (id: number, bytes: Uint8Array, changes: Partial<VisitMediaItem> = {}): VisitMediaItem => ({
        ...file(id, MediaKind.AUDIO, bytes),
        ...changes,
      })
      held = visit({
        media: [
          // Kind audio, but a JPEG type and extension: the row is inconsistent.
          asAudio(1, PHOTO_WITH_GPS, { mime: 'image/jpeg', storagePath: `${VISIT}/${mediaId(1)}.jpg` }),
          // Everything says audio, and the bytes are a JPEG with its metadata.
          asAudio(2, PHOTO_WITH_GPS),
          // The same, with a JPEG that is already clean.
          asAudio(3, CLEAN),
          // A type that is not its extension's.
          asAudio(4, VOICE, { mime: 'audio/mp4' }),
          // A photo whose row says png.
          { ...photo(5), mime: 'image/png', storagePath: `${VISIT}/${mediaId(5)}.png` },
          note(6),
        ],
      })

      await publishVisit(event, VISIT)

      expect(discord.postToThread.mock.calls.at(-1)?.[3].map((item) => item.filename)).toEqual(['nota-de-voz-6.webm'])
      expect(held.media.map((item) => item.postedMessageId !== null)).toEqual([false, false, false, false, false, true])
      const reasons = vi.mocked(logger.error).mock.calls.map(([, err]) => String((err as Error).message))
      expect(reasons[0]).toContain('do not agree')
      expect(reasons[1]).toContain('its bytes are not audio')
      expect(reasons[2]).toContain('its bytes are not audio')
      expect(reasons[3]).toContain('do not agree')
      expect(reasons[4]).toContain('do not agree')
    })

    it('a HEIC or a PNG recorded as a voice note is not posted, in either format it may claim', async () => {
      const asM4a = (id: number, bytes: Uint8Array) => ({
        ...file(id, MediaKind.AUDIO, bytes),
        mime: 'audio/mp4',
        storagePath: `${VISIT}/${mediaId(id)}.m4a`,
      })
      held = visit({ media: [asM4a(1, HEIC), asM4a(2, PNG), file(3, MediaKind.AUDIO, PNG), asM4a(4, new Uint8Array([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii('M4A '), 0, 0]) ), note(5)] })

      await publishVisit(event, VISIT)

      expect(discord.postToThread.mock.calls.at(-1)?.[3].map((item) => item.filename)).toEqual(['nota-de-voz-4.m4a', 'nota-de-voz-5.webm'])
      expect(held.media.map((item) => item.postedMessageId !== null)).toEqual([false, false, false, true, true])
      const logged = vi.mocked(logger.error).mock.calls.map(([, err]) => String((err as Error).message))
      expect(logged).toHaveLength(3)
      expect(logged.join(' ')).toContain('its bytes are not audio')
      expect(logged.join(' ')).not.toContain('GPS-SECRET')
    })

    it('ogg and mp3 are not audio of a visit, whatever the row says', async () => {
      held = visit({
        media: [
          { ...note(1), mime: 'audio/ogg', storagePath: `${VISIT}/${mediaId(1)}.ogg` },
          { ...note(2), mime: 'audio/mpeg', storagePath: `${VISIT}/${mediaId(2)}.mp3` },
        ],
      })
      await publishVisit(event, VISIT)
      expect(withFiles()).toHaveLength(0)
    })

    it('the 40 files that go are those the server received first, not those the phone says were taken first', async () => {
      const media = Array.from({ length: 41 }, (_, index) => photo(index + 1))
      // The phone says its last file was taken first, but the server received it last.
      media[40] = { ...media[40]!, capturedAt: '2026-12-01T00:00:00.000Z', receivedAt: '2026-12-01T14:50:00.000Z' }
      held = visit({ media: media.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)) })

      await publishVisit(event, VISIT)

      expect(held.media.find((item) => item.id === mediaId(41))?.postedMessageId).toBeNull()
      expect(held.media.filter((item) => item.postedMessageId !== null)).toHaveLength(40)
      const logged = vi.mocked(logger.error).mock.calls.filter(([, err]) => String((err as Error).message).includes('beyond'))
      expect(logged).toHaveLength(1)
    })

    it('the first files are ordered by the instant they were received, not by how the text of that instant sorts', async () => {
      const media = Array.from({ length: 41 }, (_, index) => ({ ...photo(index + 1), receivedAt: '2026-12-01T14:00:00.000Z' }))
      // The last one arrived EARLIEST (15:00 at +05:00 is 10:00 UTC, before 14:00 UTC), though its text sorts after.
      media[40] = { ...media[40]!, receivedAt: '2026-12-01T15:00:00.000+05:00' }
      held = visit({ media })

      await publishVisit(event, VISIT)

      expect(held.media.find((item) => item.id === mediaId(41))?.postedMessageId).not.toBeNull()
      expect(held.media.filter((item) => item.postedMessageId !== null)).toHaveLength(40)
    })

    it('what is posted is named and typed by the server\'s own table, not by the row', async () => {
      held = visit({ media: [{ ...note(1), mime: 'audio/webm;codecs=opus' }, photo(2)] })

      await publishVisit(event, VISIT)

      const posted = discord.postToThread.mock.calls.at(-1)?.[3] ?? []
      expect(posted.map((item) => [item.filename, item.data.type])).toEqual([
        ['nota-de-voz-1.webm', 'audio/webm'],
        ['foto-2.jpg', 'image/jpeg'],
      ])
    })

    it('a message of files carries at most 8 MiB: bigger ones are split by size, not only by count', async () => {
      const big = (id: number) => file(id, MediaKind.AUDIO, Uint8Array.from({ length: 5 * 1024 * 1024 }, (_, at) => [0x1a, 0x45, 0xdf, 0xa3][at] ?? 0))
      held = visit({ media: [big(1), big(2), big(3)] })

      await publishVisit(event, VISIT)

      expect(withFiles().map((message) => message.files.length)).toEqual([1, 1, 1])
    })

    it('only the first 40 files of a visit are posted; the rest are left out and logged', async () => {
      held = visit({ media: Array.from({ length: 45 }, (_, index) => photo(index + 1)) })

      await publishVisit(event, VISIT)

      expect(withFiles().map((message) => message.files.length)).toEqual([10, 10, 10, 10])
      expect(held.media.filter((item) => item.postedMessageId !== null)).toHaveLength(40)
      expect(String((vi.mocked(logger.error).mock.calls[0]?.[1] as Error).message)).toContain('5 beyond the first 40')
      // Asked again: the same 40, nothing more.
      await publishVisit(event, VISIT)
      expect(withFiles()).toHaveLength(4)
    })

    it('a batch Discord refuses as too large is left out and logged, never tried for ever', async () => {
      held = visit({ media: [photo(1), photo(2)] })
      const original = discord.postToThread.getMockImplementation()
      discord.postToThread.mockImplementation(async (...args) => {
        if (args[3].length > 0) {
          throw apiError('SERVER_ERROR', 'x', Object.assign(new FetchError('too large'), { response: { status: 413 }, options: { method: 'POST' } }))
        }
        return original!(...args)
      })

      await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)

      expect(held.postedMessageId).not.toBeNull()
      expect(held.media.every((item) => item.postedMessageId === null)).toBe(true)
      expect(String((vi.mocked(logger.error).mock.calls[0]?.[1] as Error).message)).toContain('too large')
    })

    it('files are read when their message comes, not all at once', async () => {
      held = visit({ media: Array.from({ length: 23 }, (_, index) => photo(index + 1)) })
      const order: string[] = []
      repository.downloadVisitMedia.mockImplementation(async () => {
        order.push('read')
        return new Blob([CLEAN])
      })
      const original = discord.postToThread.getMockImplementation()
      discord.postToThread.mockImplementation(async (...args) => {
        order.push(args[3].length > 0 ? 'post' : 'text')
        return original!(...args)
      })

      await publishVisit(event, VISIT)

      expect(order.slice(0, 12)).toEqual(['text', ...Array(10).fill('read'), 'read', 'post'].slice(0, 12))
      expect(order.filter((step) => step === 'post')).toHaveLength(3)
    })
  })

  describe('what the server derives', () => {
    it('is written with one session of the robot, signed in before the first post and out at the end', async () => {
      held = visit({ media: [photo(1)] })

      await publishVisit(event, VISIT)

      expect(robot.botSession).toHaveBeenCalledTimes(1)
      expect(robot.endBotSession).toHaveBeenCalledWith(event, ROBOT)
      expect(repository.recordVisitPost).toHaveBeenCalledWith(event, ROBOT, VISIT, expect.any(String))
      expect(repository.recordVisitMediaPosts).toHaveBeenCalledWith(event, ROBOT, [mediaId(1)], expect.any(String))
      // The review that precedes it shares that session instead of opening another.
      const [, , shared] = review.ensureVisitReviewed.mock.calls[0] ?? []
      expect(await shared?.token()).toBe(ROBOT)
      expect(robot.botSession).toHaveBeenCalledTimes(1)
      // The author is proven with the technician's own token: no robot token is ever passed to that.
      expect(repository.findVisitForReview).toHaveBeenCalledWith(event, VISIT)
      expect(vi.mocked(logger.error)).not.toHaveBeenCalled()
    })

    it('a robot that cannot sign in posts nothing: the visit stays saved and the phone tries again', async () => {
      robot.botSession.mockRejectedValue(new Error('sin sesión'))

      await expect(publishVisit(event, VISIT)).rejects.toMatchObject({
        statusCode: 500,
        data: { message: 'La visita se guardó, pero aún no se pudo publicar.' },
      })

      expect(discord.postToThread).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith('visit-publish', expect.any(Error))
      expect(held.postedMessageId).toBeNull()
    })

    it('a robot the database refuses is the server\'s setup: logged, retryable, never a refusal that blames the author', async () => {
      const { RobotRefusedError } = await vi.importActual<typeof Repository>('~~/server/utils/visits-repository')
      repository.recordVisitPost.mockRejectedValue(new RobotRefusedError('/rpc/record_visit_post'))

      const refused = await publishVisit(event, VISIT).catch((err: unknown) => err)

      expect(refused).toMatchObject({ statusCode: 500, data: { message: 'La visita se guardó, pero aún no se pudo publicar.' } })
      expect(JSON.stringify(refused)).not.toMatch(/Solo quien abrió/)
      expect(robot.endBotSession).toHaveBeenCalledWith(event, ROBOT)
    })

    it('a robot the database refuses posts nothing: it is proven before the first post', async () => {
      const { RobotRefusedError } = await vi.importActual<typeof Repository>('~~/server/utils/visits-repository')
      repository.recordVisitMediaPosts.mockRejectedValue(new RobotRefusedError('/rpc/record_visit_media_posts'))
      held = visit({ media: [photo(1)] })

      const refused = await publishVisit(event, VISIT).catch((err: unknown) => err)

      expect(refused).toMatchObject({ statusCode: 500, data: { message: 'La visita se guardó, pero aún no se pudo publicar.' } })
      expect(discord.postToThread).not.toHaveBeenCalled()
      expect(repository.recordVisitMediaPosts).toHaveBeenCalledWith(event, ROBOT, [], '0')
      expect(robot.endBotSession).toHaveBeenCalledWith(event, ROBOT)
    })

    it('two publishes within the nonce window record one message', async () => {
      const results = await Promise.all([publishVisit(event, VISIT), publishVisit(event, VISIT)])

      expect(results).toEqual([VisitPublishOutcome.PUBLISHED, VisitPublishOutcome.PUBLISHED])
      expect(live()).toHaveLength(1)
      expect(held.postedMessageId).toBe(thread[0]?.id)
      expect(discord.deleteMessage).not.toHaveBeenCalled()
    })

    it('a recording that fails after the post fails the publish, and the retry finds the same message', async () => {
      repository.recordVisitPost.mockRejectedValueOnce(new Error('database down'))

      await expect(publishVisit(event, VISIT)).rejects.toThrow('database down')
      await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)

      expect(texts()).toHaveLength(1)
    })
  })

  describe('when Discord does not take it', () => {
    it('an outage, a rate limit or a bare 403 fails the publish to be tried again, and nothing is recorded', async () => {
      for (const refusal of [DISCORD_DOWN, BARE_FORBIDDEN]) {
        refusals.set(THREAD, refusal)
        const failed = await publishVisit(event, VISIT).catch((err: unknown) => err)
        expect(failed).toMatchObject({ statusCode: 500 })
        expect(held.postedMessageId).toBeNull()
      }
      expect(repository.recordVisitPost).not.toHaveBeenCalled()

      refusals.clear()
      await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.PUBLISHED)
    })

    it('a thread the bot can never post in is no_channel, logged, and nothing is marked posted', async () => {
      for (const refusal of [MISSING_ACCESS, UNKNOWN_CHANNEL]) {
        vi.mocked(logger.error).mockClear()
        refusals.set(THREAD, refusal)

        await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.NO_CHANNEL)

        expect(held.postedMessageId).toBeNull()
        expect(logger.error).toHaveBeenCalledWith('discord', expect.objectContaining({ message: expect.stringContaining('0054') }))
      }
      expect(repository.recordVisitPost).not.toHaveBeenCalled()
    })

    it('a thread that closes after the visit went out leaves its files for no_channel as well', async () => {
      held = visit({ media: [photo(1)] })
      const original = discord.postToThread.getMockImplementation()
      let posts = 0
      discord.postToThread.mockImplementation(async (...args) => {
        if (posts++ === 1) refusals.set(THREAD, MISSING_ACCESS)
        return original!(...args)
      })

      await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.NO_CHANNEL)

      // The message of the visit did land, so it is recorded; the file is not.
      expect(held.postedMessageId).not.toBeNull()
      expect(held.media[0]?.postedMessageId).toBeNull()
    })
  })

  describe('what the farm\'s thread reads', () => {
    it('is the operational report: nothing of places, readings, clocks or alerts, whatever the visit holds', async () => {
      held = visit({
        goodReview: reviewRecord(false, {
          ...FIXED,
          novedades: [{ tipo: 'robo', descripcion: 'Se llevaron cable', equipo: 'bandeja' }],
        }),
        media: [photo(1)],
        closing: { closedAt: '2026-12-02T01:12:00.000Z', reason: VisitCloseReason.AUTOMATIC },
      })

      await publishVisit(event, VISIT)

      for (const message of live()) {
        expect(message.content).not.toMatch(/📍|km| m de|ubicaci|lejos|cerca de|fuera de|coordenad|lectura|simulad|reloj|alerta|GPS|integridad/i)
      }
      expect(texts()[0]?.content).toContain('se cerró sola')
    })

    it('typed text cannot mention anyone, in the visit or in what is said of it', async () => {
      held = visit({
        review: reviewRecord(true, null),
        text: { id: '70000000-0000-4000-8000-000000000001', body: '@everyone <@123456789012345678>', writtenAt: '2026-12-01T15:00:00.000Z', receivedAt: '2026-12-01T15:00:01.000Z' },
      })

      await publishVisit(event, VISIT)

      expect(texts()[0]?.content).not.toMatch(/@everyone|(?<!\\)<@/)
    })
  })
})

describe('the extraction a review kept is the one that is posted', () => {
  it('reads back what extractionJson wrote', async () => {
    held = visit({
      goodReview: reviewRecord(
        false,
        extractionJson({
          motive: { kind: VisitMotive.INSPECTION, text: 'Revisión general' },
          work: [{ description: 'Limpió módulos', state: WorkState.PENDING }],
          findings: [],
          equipment: [],
          people: [],
          notes: null,
        }),
      ),
    })

    await publishVisit(event, VISIT)

    expect(texts()[0]?.content).toContain('**A qué vino:** Inspección — revisión general')
    expect(texts()[0]?.content).toContain('• 🔜 Limpió módulos')
  })
})

describe('publishVisitText (the robot, for a visit nobody published)', () => {
  it('a swept visit is posted as text with the files pending and the technician\'s publish posts only the files', async () => {
    held = visit({ goodReview: reviewRecord(false, FIXED), media: [photo(1), note(2, 'Cambié el fusible')] })

    await expect(publishVisitText(event, ROBOT, structuredClone(held))).resolves.toEqual({ outcome: VisitPublishOutcome.PUBLISHED, refusal: null })

    expect(thread).toHaveLength(1)
    expect(thread[0]).toMatchObject({ threadId: THREAD, key: `visit:${VISIT}`, files: [] })
    expect(thread[0]?.content).toContain('**A qué vino:** Correctivo — el inversor 2 no arrancaba')
    expect(thread[0]?.content.endsWith('\n(archivos pendientes)')).toBe(true)
    expect(repository.recordVisitPost).toHaveBeenCalledWith(event, ROBOT, VISIT, thread[0]?.id)
    // The robot never reads a file, nor needs the author: it has no access to the bucket.
    expect(repository.downloadVisitMedia).not.toHaveBeenCalled()
    expect(repository.findVisitForReview).not.toHaveBeenCalled()

    // The technician's publish, later: the text is out, so only the files go, below it.
    await expect(publishVisit(event, VISIT)).resolves.toBe(VisitPublishOutcome.ALREADY_PUBLISHED)
    expect(texts()).toHaveLength(1)
    expect(withFiles()).toHaveLength(1)
    expect(withFiles()[0]?.files).toHaveLength(2)
    expect(held.media.every((item) => item.postedMessageId === withFiles()[0]?.id)).toBe(true)
  })

  it('a visit with nothing but text says nothing of files', async () => {
    held = visit({ text: { id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', body: 'Todo en orden', writtenAt: '2026-12-01T14:00:00.000Z', receivedAt: '2026-12-01T14:00:00.000Z' } })

    await publishVisitText(event, ROBOT, structuredClone(held))

    expect(texts()[0]?.content).toContain('📝 Todo en orden')
    expect(texts()[0]?.content).not.toContain('archivos pendientes')
  })

  it('a visit with a post is not posted again', async () => {
    held = visit({ postedMessageId: '1400000000000000099' })

    await expect(publishVisitText(event, ROBOT, structuredClone(held))).resolves.toEqual({ outcome: VisitPublishOutcome.ALREADY_PUBLISHED, refusal: null })
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('when the technician\'s own publish recorded first, the robot\'s message is the stray and goes', async () => {
    recordedElsewhere = '1400000000000000777'
    held = visit({ goodReview: reviewRecord(false, FIXED) })

    await expect(publishVisitText(event, ROBOT, structuredClone(held))).resolves.toEqual({ outcome: VisitPublishOutcome.ALREADY_PUBLISHED, refusal: null })
    expect(live()).toHaveLength(0)
  })

  it('a farm without a thread is skipped without error, and so is a thread the bot can never post in', async () => {
    held = visit({ farm: { id: FARM, code: '0054', name: 'Magangué Occidente', discordThreadId: null } })
    await expect(publishVisitText(event, ROBOT, structuredClone(held))).resolves.toEqual({ outcome: VisitPublishOutcome.NO_CHANNEL, refusal: null })

    held = visit()
    refusals.set(THREAD, MISSING_ACCESS)
    await expect(publishVisitText(event, ROBOT, structuredClone(held))).resolves.toEqual({ outcome: VisitPublishOutcome.NO_CHANNEL, refusal: { status: 403, code: 50001 } })
    expect(repository.recordVisitPost).not.toHaveBeenCalled()
  })

  it('a Discord that fails is thrown, for the sweep to log and try tomorrow', async () => {
    refusals.set(THREAD, DISCORD_DOWN)

    await expect(publishVisitText(event, ROBOT, structuredClone(visit()))).rejects.toThrow()
    expect(repository.recordVisitPost).not.toHaveBeenCalled()
  })
})
