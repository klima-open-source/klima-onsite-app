import type Anthropic from '@anthropic-ai/sdk'
import type { H3Event } from 'h3'
import type * as Claude from '~~/server/utils/claude'
import type * as Repository from '~~/server/utils/visits-repository'
import type * as Robot from '~~/server/utils/reminder-bot'
import type * as Transcription from '~~/server/utils/transcription'
import type { VisitForReview, VisitMediaItem } from '~/features/visits/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { ReviewStatus } from '~/features/reports/review'
import { MediaKind } from '~/features/reports/types'
import { VisitPoint } from '~/features/visits/points'
import { ensureVisitReviewed, reviewVisit } from '~~/server/utils/visit-review'
import { RobotRefusedError } from '~~/server/utils/visits-repository'

// How the review of a visit is carried out: what is saved, in what order, and when Claude is not
// asked at all. Supabase, Groq and Claude are stand-ins; the prompt, the parser and the outcome
// are the real ones.

const repository = vi.hoisted(() => ({
  findVisitForReview: vi.fn<typeof Repository.findVisitForReview>(),
  saveVisitReview: vi.fn<typeof Repository.saveVisitReview>(),
  recordVisitReviewFailure: vi.fn<typeof Repository.recordVisitReviewFailure>(),
  downloadVisitMedia: vi.fn<typeof Repository.downloadVisitMedia>(),
  saveVisitTranscript: vi.fn<typeof Repository.saveVisitTranscript>(),
  canWriteVisit: vi.fn<typeof Repository.canWriteVisit>(),
}))
vi.mock('~~/server/utils/visits-repository', async (importOriginal) => ({
  ...(await importOriginal<typeof Repository>()),
  ...repository,
}))

const robot = vi.hoisted(() => ({
  botSession: vi.fn<typeof Robot.botSession>(),
  endBotSession: vi.fn<typeof Robot.endBotSession>(),
}))
vi.mock('~~/server/utils/reminder-bot', () => robot)

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn<typeof Transcription.transcribe>() }))
vi.mock('~~/server/utils/transcription', () => ({ transcribe }))

const { modelAccess, create } = vi.hoisted(() => ({
  modelAccess: vi.fn<typeof Claude.modelAccess>(),
  create:
    vi.fn<(body: Anthropic.MessageCreateParamsNonStreaming, options?: { timeout: number }) => Promise<unknown>>(),
}))
vi.mock('~~/server/utils/claude', async (importOriginal) => ({
  ...(await importOriginal<typeof Claude>()),
  modelAccess,
}))

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const VISIT_ID = '3c4d5e6f-7081-4923-ab4c-5d6e7f809102'
const PROJECT_ID = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const NOTE_1 = '4d5e6f70-8192-4a34-bc5d-6e7f80910213'
const NOTE_2 = '5e6f7081-92a3-4b45-8c6e-7f8091021324'
const PHOTO = '6f708192-a3b4-4c56-9d7f-809102132435'
const TEXT_ID = '708192a3-b4c5-4d67-8e80-910213243546'

const event = { context: {} } as H3Event
/** The robot's session: never the technician's. */
const ROBOT = 'token-del-robot'

function media(id: string, kind: MediaKind, transcript: string | null = null): VisitMediaItem {
  return {
    id,
    kind,
    storagePath: `${VISIT_ID}/${id}.${kind === MediaKind.AUDIO ? 'webm' : 'jpg'}`,
    mime: kind === MediaKind.AUDIO ? 'audio/webm' : 'image/jpeg',
    contentSha256: 'a'.repeat(64),
    byteSize: 1234,
    durationS: kind === MediaKind.AUDIO ? 30 : null,
    capturedAt: '2026-12-02T14:40:00.000Z',
    receivedAt: '2026-12-02T14:41:00.000Z',
    transcript,
    transcriptSavedAt: transcript === null ? null : '2026-12-02T14:42:00.000Z',
    postedMessageId: null,
  }
}

const note = (id: string, transcript: string | null = null) => media(id, MediaKind.AUDIO, transcript)

function visit(changes: Partial<VisitForReview> = {}): VisitForReview {
  return {
    visit: { id: VISIT_ID, projectId: PROJECT_ID, openedAt: '2026-12-02T14:30:00.000Z', technicianName: 'Olivo Técnico' },
    closing: null,
    farm: { id: PROJECT_ID, code: '0054', name: 'Magangué Occidente', discordThreadId: '1384510618622758952' },
    review: null,
    goodReview: null,
    text: null,
    textsReceivedAt: null,
    media: [],
    postedMessageId: null,
    ...changes,
  }
}

/** What the stand-in database holds: one visit, as the database would give it. */
let held = visit()

/** Claude answers each call with the next of these, as the JSON it was asked for. */
function claudeAnswers(...replies: Record<string, unknown>[]): void {
  for (const reply of replies) {
    create.mockResolvedValueOnce({ content: [{ type: 'text', text: JSON.stringify(reply) }], stop_reason: 'end_turn' })
  }
}

/** A review the database kept, at 15:00 unless said otherwise. */
function saved(failed: boolean, covered: VisitPoint[] = [], createdAt = '2026-12-02T15:00:00.000Z') {
  return {
    id: TEXT_ID,
    createdAt,
    failed,
    extraction: failed ? null : {},
    covered,
    removedItems: 0,
    reportedTheft: false,
  }
}

/** The server's clock in these tests: an hour after the reviews the cases hold (15:00). */
const NOW = '2026-12-02T16:00:00.000Z'

afterEach(() => {
  vi.useRealTimers()
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  vi.resetAllMocks()
  held = visit()
  repository.findVisitForReview.mockImplementation(async () => held)
  repository.canWriteVisit.mockResolvedValue(true)
  robot.botSession.mockResolvedValue(ROBOT)
  repository.downloadVisitMedia.mockImplementation(async (_event, path) => new Blob([path]))
  modelAccess.mockResolvedValue({ client: { messages: { create } } as unknown as Anthropic, model: 'claude-test' })
})

describe('reviewVisit', () => {
  it('saves what Claude made of the notes and marks what is missing', async () => {
    held = visit({ media: [note(NOTE_1), media(PHOTO, MediaKind.PHOTO)] })
    transcribe.mockResolvedValue('Vine por el inversor dos, que no arrancaba. Cambié el fusible. Retiré dos módulos y se llevaron cable.')
    claudeAnswers({
      motivo: { tipo: 'correctivo', texto: 'El inversor 2 no arrancaba' },
      trabajos: [{ descripcion: 'Cambió el fusible', estado: 'hecho' }],
      novedades: [{ tipo: 'robo', descripcion: 'Se llevaron cable', equipo: null }],
      equipos: [{ movimiento: 'retirado', descripcion: 'Módulos', cantidad: 2, serial: null, destino: null }],
      cubiertos: ['motivo', 'trabajo', 'novedades', 'equipos'],
    })

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome).toEqual({
      status: ReviewStatus.REVIEWED,
      covered: [VisitPoint.MOTIVE, VisitPoint.WORK, VisitPoint.FINDINGS, VisitPoint.EQUIPMENT],
      missing: [VisitPoint.PEOPLE],
      inaudible: false,
    })
    expect(repository.saveVisitReview).toHaveBeenCalledWith(
      event,
      ROBOT,
      VISIT_ID,
      expect.objectContaining({ equipment: [expect.objectContaining({ move: 'retirado', quantity: 2 })] }),
      [VisitPoint.MOTIVE, VisitPoint.WORK, VisitPoint.FINDINGS, VisitPoint.EQUIPMENT],
      expect.any(Number),
    )
    // The photo is only counted for Claude, never read; the farm and the day are in what it reads.
    const [request] = create.mock.calls[0] ?? []
    const prompt = String((request?.messages[0] as { content: string }).content)
    expect(prompt).toContain('Granja: 0054 Magangué Occidente')
    expect(prompt).toContain('Fotos adjuntas: 1')
    expect(request?.model).toBe('claude-test')
  })

  it('a note is transcribed once and kept', async () => {
    held = visit({ media: [note(NOTE_1), note(NOTE_2, 'Ya estaba transcrita.')] })
    transcribe.mockResolvedValue('Cambié un fusible en el string cuatro.')
    claudeAnswers({ trabajos: [{ descripcion: 'Cambió un fusible', estado: 'hecho' }], cubiertos: ['trabajo'] })

    await reviewVisit(event, VISIT_ID)

    expect(transcribe).toHaveBeenCalledTimes(1)
    expect(repository.saveVisitTranscript).toHaveBeenCalledTimes(1)
    expect(repository.saveVisitTranscript).toHaveBeenCalledWith(event, ROBOT, NOTE_1, 'Cambié un fusible en el string cuatro.')
    // The one already heard is read as it was kept, and goes to Claude with the other.
    const prompt = String(((create.mock.calls[0]?.[0].messages[0]) as { content: string }).content)
    expect(prompt).toContain('Ya estaba transcrita.')
    expect(prompt).toContain('Cambié un fusible en el string cuatro.')
  })

  it('Groq down records a failed review and answers unavailable', async () => {
    held = visit({ media: [note(NOTE_1)] })
    transcribe.mockResolvedValue(null)

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome).toEqual({ status: ReviewStatus.UNAVAILABLE, covered: [], missing: [], inaudible: false })
    expect(repository.recordVisitReviewFailure).toHaveBeenCalledWith(event, ROBOT, VISIT_ID, expect.any(Number))
    expect(repository.saveVisitTranscript).not.toHaveBeenCalled()
    expect(modelAccess).not.toHaveBeenCalled()
    expect(repository.saveVisitReview).not.toHaveBeenCalled()
  })

  it('a note Groq could not read, after a silent one, is not called inaudible', async () => {
    held = visit({ media: [note(NOTE_1, ''), note(NOTE_2)] })
    transcribe.mockResolvedValue(null)

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(outcome.inaudible).toBe(false)
    expect(repository.recordVisitReviewFailure).toHaveBeenCalledTimes(1)
  })

  it('Claude down, slow or not configured records a failure and blocks nothing', async () => {
    held = visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')] })

    modelAccess.mockResolvedValueOnce(null)
    expect((await reviewVisit(event, VISIT_ID)).status).toBe(ReviewStatus.UNAVAILABLE)

    create.mockRejectedValueOnce(new Error('timeout'))
    expect((await reviewVisit(event, VISIT_ID)).status).toBe(ReviewStatus.UNAVAILABLE)

    expect(repository.recordVisitReviewFailure).toHaveBeenCalledTimes(2)
    expect(repository.saveVisitReview).not.toHaveBeenCalled()
  })

  it('less than MIN_SPOKEN_CHARS does not call Claude', async () => {
    held = visit({ media: [note(NOTE_1)] })
    transcribe.mockResolvedValue('mm... sí.')

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(modelAccess).not.toHaveBeenCalled()
    expect(outcome).toMatchObject({ status: ReviewStatus.REVIEWED, inaudible: true, covered: [] })
    expect(outcome.missing).toHaveLength(5)
    expect(repository.saveVisitReview).not.toHaveBeenCalled()
    expect(repository.recordVisitReviewFailure).not.toHaveBeenCalled()
  })

  it('what Claude hears as nothing about the visit is kept as nothing', async () => {
    held = visit({ media: [note(NOTE_1, 'Gracias por ver el video, hasta la próxima vez')] })
    claudeAnswers({ sin_reporte: true, cubiertos: [] })

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome.inaudible).toBe(true)
    expect(repository.saveVisitReview).not.toHaveBeenCalled()
    // Recorded as a failure row, so that the 10-minute dedupe of the database caps the calls; the cause stays in the log.
    expect(repository.recordVisitReviewFailure).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith('visit-review', expect.objectContaining({ message: expect.stringContaining('sin_reporte') }))
  })

  it('a visit judged as noise does not call Claude again while nothing is new and the failure is fresh', async () => {
    const noise = 'Gracias por ver el video, hasta la próxima vez'
    // Judged as noise 3 minutes ago: the failure row says so.
    held = visit({ media: [note(NOTE_1, noise)], review: saved(true, [], '2026-12-02T15:57:00.000Z') })

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(modelAccess).not.toHaveBeenCalled()
    expect(robot.botSession).not.toHaveBeenCalled()
    expect(repository.recordVisitReviewFailure).not.toHaveBeenCalled()
  })

  it('something new, or ten minutes, make a failed visit worth asking Claude about again', async () => {
    const heard = 'Cambié un fusible en el string cuatro.'
    const cases: VisitForReview[] = [
      // 11 minutes ago, nothing new.
      visit({ media: [note(NOTE_1, heard)], review: saved(true, [], '2026-12-02T15:49:00.000Z') }),
      // 3 minutes ago, but a text arrived after it.
      visit({
        media: [note(NOTE_1, heard)],
        review: saved(true, [], '2026-12-02T15:57:00.000Z'),
        text: { id: TEXT_ID, body: 'Y retiré un módulo.', writtenAt: '2026-12-02T15:58:00.000Z', receivedAt: '2026-12-02T15:58:01.000Z' },
      }),
    ]
    for (const item of cases) {
      held = item
      create.mockClear()
      claudeAnswers({ trabajos: [{ descripcion: 'Cambió un fusible', estado: 'hecho' }], cubiertos: ['trabajo'] })
      await reviewVisit(event, VISIT_ID)
      expect(create).toHaveBeenCalledTimes(1)
    }
  })

  it('a robot refused as not the robot is the server\'s setup: logged, answered unavailable, never «Solo quien abrió»', async () => {
    held = visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')] })
    claudeAnswers({ trabajos: [{ descripcion: 'Cambió un fusible', estado: 'hecho' }], cubiertos: ['trabajo'] })
    repository.saveVisitReview.mockRejectedValue(new RobotRefusedError('/rpc/apply_visit_review'))

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome).toEqual({ status: ReviewStatus.UNAVAILABLE, covered: [], missing: [], inaudible: false })
    // The session was still signed out.
    expect(robot.endBotSession).toHaveBeenCalledWith(event, ROBOT)
  })

  it('a robot refused while a note is transcribed is unavailable too, and ensureVisitReviewed stays quiet about it', async () => {
    held = visit({ media: [note(NOTE_1)] })
    transcribe.mockResolvedValue('Cambié un fusible en el string cuatro.')
    repository.saveVisitTranscript.mockRejectedValue(new RobotRefusedError('/rpc/save_visit_transcript'))

    expect((await reviewVisit(event, VISIT_ID)).status).toBe(ReviewStatus.UNAVAILABLE)
    await expect(ensureVisitReviewed(event, VISIT_ID)).resolves.toBeUndefined()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('a refusal of the author, before the robot is involved, still says who may review', async () => {
    held = visit({ media: [note(NOTE_1)] })
    repository.canWriteVisit.mockResolvedValue(false)
    await expect(reviewVisit(event, VISIT_ID)).rejects.toMatchObject({ statusCode: 403 })
  })

  it('an unreadable reply is asked for once more, and then recorded as a failure with nothing of it in the log', async () => {
    held = visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro, secreto 4321.')] })
    create.mockResolvedValue({ content: [{ type: 'text', text: 'No pude. Mi respuesta: secreto 4321' }], stop_reason: 'end_turn', usage: { output_tokens: 9 } })

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(create).toHaveBeenCalledTimes(2)
    expect(repository.recordVisitReviewFailure).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(vi.mocked(logger.error).mock.calls.map(([, err]) => String((err as Error).message)))
    expect(logged).not.toMatch(/secreto|4321|fusible/)
  })

  it('typed text alone is reviewed, and nothing at all is not', async () => {
    held = visit({
      text: { id: TEXT_ID, body: 'Estaba solo. No saqué nada.', writtenAt: '2026-12-02T15:00:00.000Z', receivedAt: '2026-12-02T15:00:01.000Z' },
    })
    claudeAnswers({ cubiertos: ['personas', 'equipos'] })

    const outcome = await reviewVisit(event, VISIT_ID)
    expect(outcome.covered).toEqual([VisitPoint.EQUIPMENT, VisitPoint.PEOPLE])
    expect(transcribe).not.toHaveBeenCalled()

    held = visit({ media: [media(PHOTO, MediaKind.PHOTO)] })
    create.mockClear()
    expect((await reviewVisit(event, VISIT_ID)).status).toBe(ReviewStatus.UNAVAILABLE)
    expect(create).not.toHaveBeenCalled()
    expect(repository.recordVisitReviewFailure).not.toHaveBeenCalled()
  })

  it('signs the robot in once per request, writes every derived row with it, and signs it out', async () => {
    held = visit({ media: [note(NOTE_1), note(NOTE_2)] })
    transcribe.mockResolvedValue('Cambié un fusible en el string cuatro.')
    claudeAnswers({ trabajos: [{ descripcion: 'Cambió un fusible', estado: 'hecho' }], cubiertos: ['trabajo'] })

    await reviewVisit(event, VISIT_ID)

    expect(robot.botSession).toHaveBeenCalledTimes(1)
    expect(repository.saveVisitTranscript).toHaveBeenCalledTimes(2)
    for (const call of [...repository.saveVisitTranscript.mock.calls, ...repository.saveVisitReview.mock.calls]) {
      expect(call[1]).toBe(ROBOT)
    }
    expect(robot.endBotSession).toHaveBeenCalledWith(event, ROBOT)
    // The author is proven with the technician's own token (no robot token is ever passed to those).
    expect(repository.findVisitForReview).toHaveBeenCalledWith(event, VISIT_ID)
    expect(repository.canWriteVisit).toHaveBeenCalledWith(event, VISIT_ID)
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain(ROBOT)
  })

  it('a robot that cannot sign in blocks nothing: the answer is unavailable, nothing is derived, and it is logged', async () => {
    held = visit({ media: [note(NOTE_1)] })
    robot.botSession.mockRejectedValue(new Error('sin sesión'))

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome).toEqual({ status: ReviewStatus.UNAVAILABLE, covered: [], missing: [], inaudible: false })
    expect(logger.error).toHaveBeenCalledWith('visit-review', expect.any(Error))
    // Nothing was paid for, and nothing was written.
    expect(transcribe).not.toHaveBeenCalled()
    expect(modelAccess).not.toHaveBeenCalled()
    expect(repository.saveVisitTranscript).not.toHaveBeenCalled()
    expect(repository.saveVisitReview).not.toHaveBeenCalled()
    expect(repository.recordVisitReviewFailure).not.toHaveBeenCalled()
    expect(robot.endBotSession).not.toHaveBeenCalled()
  })

  it('a visit with nothing to read, or one that needs no robot, never signs it in', async () => {
    held = visit()
    await reviewVisit(event, VISIT_ID)
    expect(robot.botSession).not.toHaveBeenCalled()
  })

  it('a visit past its 15 days, or not his, is refused before anything is read or paid for', async () => {
    held = visit({ media: [note(NOTE_1)] })
    repository.canWriteVisit.mockResolvedValue(false)

    await expect(reviewVisit(event, VISIT_ID)).rejects.toMatchObject({ statusCode: 403 })

    expect(transcribe).not.toHaveBeenCalled()
    expect(modelAccess).not.toHaveBeenCalled()
    expect(robot.botSession).not.toHaveBeenCalled()
    expect(repository.recordVisitReviewFailure).not.toHaveBeenCalled()
  })

  it('answers the review it already has, without calling Claude, when nothing is new since it', async () => {
    held = visit({
      media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
      review: saved(false),
      goodReview: saved(false, [VisitPoint.WORK, VisitPoint.MOTIVE]),
    })

    const outcome = await reviewVisit(event, VISIT_ID)

    expect(outcome).toEqual({
      status: ReviewStatus.REVIEWED,
      covered: [VisitPoint.MOTIVE, VisitPoint.WORK],
      missing: [VisitPoint.FINDINGS, VisitPoint.EQUIPMENT, VisitPoint.PEOPLE],
      inaudible: false,
    })
    expect(modelAccess).not.toHaveBeenCalled()
    expect(transcribe).not.toHaveBeenCalled()
    expect(robot.botSession).not.toHaveBeenCalled()
    expect(repository.saveVisitReview).not.toHaveBeenCalled()
  })

  it('reads again when something reached the server after the last good review: a file, a transcript or a text', async () => {
    const goodReview = saved(false, [VisitPoint.WORK])
    const cases: VisitForReview[] = [
      visit({ media: [{ ...note(NOTE_1, 'Cambié un fusible en el string cuatro.'), receivedAt: '2026-12-02T15:01:00.000Z' }], goodReview }),
      visit({ media: [{ ...note(NOTE_1, 'Cambié un fusible en el string cuatro.'), transcriptSavedAt: '2026-12-02T15:01:00.000Z' }], goodReview }),
      visit({
        media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
        text: { id: TEXT_ID, body: 'Y retiré un módulo.', writtenAt: '2026-12-02T14:00:00.000Z', receivedAt: '2026-12-02T15:01:00.000Z' },
        goodReview,
      }),
      // A text cleared after the review leaves no text, but the clearing reached the server after it.
      visit({
        media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
        text: null,
        textsReceivedAt: '2026-12-02T15:30:00.000Z',
        goodReview,
      }),
    ]
    for (const item of cases) {
      held = item
      create.mockClear()
      claudeAnswers({ trabajos: [{ descripcion: 'Cambió un fusible', estado: 'hecho' }], cubiertos: ['trabajo'] })

      await reviewVisit(event, VISIT_ID)

      expect(create).toHaveBeenCalledTimes(1)
    }
  })

  it('a failed review after a good one does not make the good one stale: only what is new does', async () => {
    held = visit({
      media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
      review: saved(true, [], '2026-12-02T15:05:00.000Z'),
      goodReview: saved(false, [VisitPoint.WORK]),
    })

    await reviewVisit(event, VISIT_ID)

    expect(modelAccess).not.toHaveBeenCalled()
  })

  it('does not review a visit that is not his: the database says so', async () => {
    repository.findVisitForReview.mockRejectedValue(Object.assign(new Error('forbidden'), { statusCode: 403 }))

    await expect(reviewVisit(event, VISIT_ID)).rejects.toMatchObject({ statusCode: 403 })
    expect(modelAccess).not.toHaveBeenCalled()
  })
})

describe('ensureVisitReviewed', () => {
  const review = (failed: boolean) => saved(failed)

  it('reads again what has not been read: never reviewed, last review failed, a note not transcribed, a text after the review', async () => {
    const cases: VisitForReview[] = [
      visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')] }),
      visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')], review: review(true) }),
      visit({ media: [note(NOTE_1)], review: review(false) }),
      visit({
        media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
        review: review(false),
        text: { id: TEXT_ID, body: 'Y retiré un módulo.', writtenAt: '2026-12-02T15:30:00.000Z', receivedAt: '2026-12-02T15:30:01.000Z' },
      }),
    ]
    for (const item of cases) {
      held = item
      modelAccess.mockResolvedValueOnce(null)
      repository.recordVisitReviewFailure.mockClear()
      transcribe.mockResolvedValue('Cambié un fusible en el string cuatro.')

      await ensureVisitReviewed(event, VISIT_ID)

      // It tried: whether it got anywhere is not what is asked here.
      expect(repository.recordVisitReviewFailure).toHaveBeenCalledTimes(1)
    }
  })

  it('a text typed offline before the review but received after it is read: the server\'s time decides, not the phone\'s', async () => {
    held = visit({
      media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
      review: review(false),
      goodReview: review(false),
      // The phone wrote it at 14:00, an hour before the review at 15:00, and it arrived at 16:00.
      text: { id: TEXT_ID, body: 'Retiré un módulo.', writtenAt: '2026-12-02T14:00:00.000Z', receivedAt: '2026-12-02T16:00:00.000Z' },
    })
    modelAccess.mockResolvedValueOnce(null)

    await ensureVisitReviewed(event, VISIT_ID)

    expect(repository.recordVisitReviewFailure).toHaveBeenCalledTimes(1)
  })

  it('a text received before the review, even if the phone wrote it after, is not read again', async () => {
    held = visit({
      media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')],
      review: review(false),
      goodReview: review(false),
      text: { id: TEXT_ID, body: 'Retiré un módulo.', writtenAt: '2026-12-02T17:00:00.000Z', receivedAt: '2026-12-02T14:30:00.000Z' },
    })

    await ensureVisitReviewed(event, VISIT_ID)

    expect(modelAccess).not.toHaveBeenCalled()
  })

  it('a visit past its 15 days is left as it is, quietly', async () => {
    held = visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')] })
    repository.canWriteVisit.mockResolvedValue(false)

    await expect(ensureVisitReviewed(event, VISIT_ID)).resolves.toBeUndefined()

    expect(modelAccess).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('leaves alone what is read, what has nothing to read, and never throws', async () => {
    held = visit({ media: [note(NOTE_1, 'Cambié un fusible en el string cuatro.')], review: review(false) })
    await ensureVisitReviewed(event, VISIT_ID)
    held = visit()
    await ensureVisitReviewed(event, VISIT_ID)
    expect(modelAccess).not.toHaveBeenCalled()

    repository.findVisitForReview.mockRejectedValue(new Error('down'))
    await expect(ensureVisitReviewed(event, VISIT_ID)).resolves.toBeUndefined()
    expect(logger.error).toHaveBeenCalledWith('visit-review', expect.any(Error))
  })
})
