import type Anthropic from '@anthropic-ai/sdk'
import RealAnthropic from '@anthropic-ai/sdk'
import type { H3Event } from 'h3'
import type { Extraction } from '~/features/reports/extraction'
import type { ReportActivity } from '~/features/reports/schemas'
import type * as Claude from '~~/server/utils/claude'
import type * as Repository from '~~/server/utils/reports-repository'
import type * as Transcription from '~~/server/utils/transcription'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import { ChecklistItem, SafetyPoint, SITE_REASONS, StorePoint } from '~/features/reports/checklist'
import { SITE_READER } from '~/features/reports/extraction'
import { ReviewStatus } from '~/features/reports/review'
import { ActivityStatus, MediaKind, ReportMoment, ReportType, VarianceReason } from '~/features/reports/types'
import { apiError } from '~~/server/utils/api-error'
import { ensureExtracted, reviewReport } from '~~/server/utils/report-review'

// How a review is carried out: what is saved, in what order, and when Claude
// is not asked at all. Supabase, Groq and Claude are stand-ins; the prompt, the
// parser and the outcome are the real ones.

const repository = vi.hoisted(() => ({
  findPublishableReport: vi.fn<typeof Repository.findPublishableReport>(),
  findOpenBlockers: vi.fn<typeof Repository.findOpenBlockers>(),
  saveResidentText: vi.fn<typeof Repository.saveResidentText>(),
  saveExtraction: vi.fn<typeof Repository.saveExtraction>(),
  recordReviewFailure: vi.fn<typeof Repository.recordReviewFailure>(),
  downloadReportMedia: vi.fn<typeof Repository.downloadReportMedia>(),
  saveTranscript: vi.fn<typeof Repository.saveTranscript>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn<typeof Transcription.transcribe>() }))
vi.mock('~~/server/utils/transcription', () => ({ transcribe }))

const { modelAccess, create } = vi.hoisted(() => ({
  modelAccess: vi.fn<typeof Claude.modelAccess>(),
  create:
    vi.fn<
      (
        body: Anthropic.MessageCreateParamsNonStreaming,
        options?: { timeout: number },
      ) => Promise<unknown>
    >(),
}))
vi.mock('~~/server/utils/claude', async (importOriginal) => ({
  ...(await importOriginal<typeof Claude>()),
  modelAccess,
}))

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const USER_ID = '5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const OTHER_USER_ID = '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a'
const PROJECT_ID = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const MORNING_ID = '3c4d5e6f-7081-4923-ab4c-5d6e7f809102'
const AFTERNOON_ID = '4d5e6f70-8192-4a34-bc5d-6e7f80910213'
const MIDDAY_ID = '5e6f7081-92a3-4b45-8c6e-7f8091021324'

const event = { context: {} } as H3Event

function report(
  id: string,
  moment: ReportMoment,
  changes: Partial<Repository.PublishableReport> = {},
): Repository.PublishableReport {
  return {
    id,
    projectId: PROJECT_ID,
    authorId: USER_ID,
    reportType: ReportType.SITE,
    moment,
    reportDate: '2026-11-30',
    discordMessageId: null,
    residentText: null,
    extractedAt: null,
    reviewCount: 0,
    extractionFailed: false,
    projectName: '0054 Magangué Occidente',
    authorName: 'Ana Residente',
    capturedAt: '2026-11-30T12:00:00.000Z',
    activities: [],
    crew: [],
    media: [],
    ...changes,
  }
}

function voiceNote(id: string, transcript: string | null = null): Repository.StoredMedia {
  return {
    id,
    kind: MediaKind.AUDIO,
    storagePath: `${PROJECT_ID}/${AFTERNOON_ID}/${id}.webm`,
    mime: 'audio/webm',
    discordMessageId: null,
    transcript,
    posts: [],
  }
}

function photo(id: string): Repository.StoredMedia {
  return {
    id,
    kind: MediaKind.PHOTO,
    storagePath: `${PROJECT_ID}/${AFTERNOON_ID}/${id}.jpg`,
    mime: 'image/jpeg',
    discordMessageId: null,
    transcript: null,
    posts: [],
  }
}

function planned(description: string): ReportActivity {
  return {
    description,
    company: 'Construyendo',
    status: ActivityStatus.PLANNED,
    planned: true,
    progressPct: null,
    varianceReason: null,
  }
}

/** What the stand-in database holds, by id. Saving through it changes it, as the real one would. */
let stored = new Map<string, Repository.PublishableReport>()

function holds(...reports: Repository.PublishableReport[]): void {
  stored = new Map(reports.map((item) => [item.id, item]))
}

function update(
  id: string,
  change: (item: Repository.PublishableReport) => Repository.PublishableReport,
) {
  const item = stored.get(id)
  if (item) stored.set(id, change(item))
}

/** Claude answers each call with the next of these, as the JSON it was asked for. */
function claudeAnswers(...replies: Record<string, unknown>[]): void {
  for (const reply of replies) {
    create.mockResolvedValueOnce({
      content: [{ type: 'text', text: JSON.stringify(reply) }],
      stop_reason: 'end_turn',
    })
  }
}

const savedIds = () => repository.saveExtraction.mock.calls.map(([, id]) => id)

beforeEach(() => {
  vi.resetAllMocks()

  repository.findPublishableReport.mockImplementation(async (_event, id) => stored.get(id) ?? null)
  repository.findOpenBlockers.mockResolvedValue([])
  repository.saveResidentText.mockImplementation(async (_event, id, text) =>
    update(id, (item) => ({ ...item, residentText: text })),
  )
  repository.saveExtraction.mockImplementation(async (_event, id, extraction: Extraction) =>
    update(id, (item) => ({
      ...item,
      extractedAt: new Date().toISOString(),
      activities: extraction.activities,
    })),
  )
  repository.downloadReportMedia.mockImplementation(async (_event, path) => new Blob([path]))

  modelAccess.mockResolvedValue({
    client: { messages: { create } } as unknown as Anthropic,
    model: 'claude-test',
  })
})

describe('reviewReport', () => {
  it('keeps the typed text even when Claude is unavailable', async () => {
    holds(report(MORNING_ID, ReportMoment.MORNING))
    modelAccess.mockResolvedValue(null)

    const outcome = await reviewReport(
      event,
      MORNING_ID,
      USER_ID,
      '  Hoy somos doce de Construyendo.\n\t',
    )

    expect(repository.saveResidentText).toHaveBeenCalledWith(
      event,
      MORNING_ID,
      'Hoy somos doce de Construyendo.',
    )
    const [savedText] = repository.saveResidentText.mock.invocationCallOrder
    const [failure] = repository.recordReviewFailure.mock.invocationCallOrder
    expect(savedText).toBeLessThan(failure ?? 0)
    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(repository.saveExtraction).not.toHaveBeenCalled()
  })

  it('does not call Claude for a silent recording', async () => {
    holds(report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue('')

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(modelAccess).not.toHaveBeenCalled()
    expect(outcome.inaudible).toBe(true)
    // Kept, so the same silence is not paid for twice.
    expect(repository.saveTranscript).toHaveBeenCalledWith(event, 'note-1', '')
    expect(repository.recordReviewFailure).not.toHaveBeenCalled()
  })

  it('does not review a voice note Groq could not transcribe', async () => {
    holds(report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue(null)

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(modelAccess).not.toHaveBeenCalled()
    expect(repository.saveTranscript).not.toHaveBeenCalled()
    expect(repository.recordReviewFailure).toHaveBeenCalledWith(
      event,
      MORNING_ID,
      expect.any(Number),
    )
    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
  })

  it('does not call it inaudible when a note Groq could not read follows a silent one', async () => {
    holds(
      report(MORNING_ID, ReportMoment.MORNING, {
        media: [voiceNote('note-1', ''), voiceNote('note-2')],
      }),
    )
    transcribe.mockResolvedValue(null)

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(repository.recordReviewFailure).toHaveBeenCalledWith(
      event,
      MORNING_ID,
      expect.any(Number),
    )
    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(outcome.inaudible).toBe(false)
    expect(outcome.covered).toEqual([])
    expect(outcome.missing).toEqual([])
  })

  it('keeps nothing when Claude hears nothing about the work in the notes', async () => {
    holds(report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1')] }))
    // Past the confidence filter: Whisper was sure of what it invented.
    transcribe.mockResolvedValue('Reporte de obra de una minigra de montaña, cerramiento.')
    claudeAnswers({ sin_reporte: true, cubiertos: [] })

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(repository.saveExtraction).not.toHaveBeenCalled()
    expect(repository.recordReviewFailure).not.toHaveBeenCalled()
    expect(outcome.inaudible).toBe(true)
    expect(outcome.missing).toHaveLength(5)
  })

  it('saves what the earlier notes said when the last one came out silent', async () => {
    holds(
      report(MORNING_ID, ReportMoment.MORNING, {
        media: [voiceNote('note-1', 'Somos doce de Construyendo.'), voiceNote('note-2')],
      }),
    )
    transcribe.mockResolvedValue('')
    claudeAnswers({
      personal: [{ empresa: 'Construyendo', cargo: '', cantidad: 12 }],
      cubiertos: ['asistencia'],
    })

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(savedIds()).toEqual([MORNING_ID])
    expect(outcome.inaudible).toBe(true)
    expect(outcome.covered).toEqual([ChecklistItem.PEOPLE])
  })

  it('reads the open blockers while the notes are transcribed', async () => {
    holds(report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1')] }))
    let finishTranscription: (text: string) => void = () => {}
    transcribe.mockReturnValue(
      new Promise((resolve) => {
        finishTranscription = resolve
      }),
    )
    claudeAnswers({ cubiertos: ['asistencia'] })

    const review = reviewReport(event, MORNING_ID, USER_ID)
    await vi.waitFor(() => expect(transcribe).toHaveBeenCalled())

    expect(repository.findOpenBlockers).toHaveBeenCalled()
    finishTranscription('Somos doce de Construyendo.')
    expect((await review).status).toBe(ReviewStatus.REVIEWED)
  })

  it('refuses someone else’s report', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { authorId: OTHER_USER_ID }))

    await expect(reviewReport(event, AFTERNOON_ID, USER_ID)).rejects.toMatchObject({
      data: { status: 'FORBIDDEN' },
    })
    expect(modelAccess).not.toHaveBeenCalled()
  })

  it('saves the extraction and marks what is missing', async () => {
    holds(report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue(
      'Somos doce de Construyendo y faltaron tres ayudantes porque no llegó el bus.',
    )
    claudeAnswers({
      personal: [{ empresa: 'Construyendo', cargo: '', cantidad: 12 }],
      ausencias: [
        { empresa: 'Construyendo', quien: 'ayudantes', cantidad: 3, motivo: 'No llegó el bus' },
      ],
      cubiertos: ['asistencia'],
    })

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(repository.saveExtraction).toHaveBeenCalledWith(
      event,
      MORNING_ID,
      expect.objectContaining({
        absences: [
          { company: 'Construyendo', who: 'ayudantes', count: 3, reason: 'No llegó el bus' },
        ],
      }),
      expect.any(Number),
    )
    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(outcome.covered).toEqual([ChecklistItem.PEOPLE])
    expect(outcome.missing).toEqual([
      ChecklistItem.DONE,
      ChecklistItem.PLAN,
      ChecklistItem.SUPPLIES,
      ChecklistItem.BLOCKERS,
    ])
    expect(outcome.prompt).toBe('Te faltó contar 4 cosas. Graba otro audio o envía así.')
  })

  it('the saved payload carries tomorrowPlan, weather and safetyTopic', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue('Mañana arrancamos el hincado del bloque 3, llovió y hubo charla de alturas.')
    claudeAnswers({
      plan_manana: ['Hincado bloque 3'],
      clima: 'lluvia',
      charla: 'trabajo en alturas',
      cubiertos: ['plan'],
    })

    const outcome = await reviewReport(event, AFTERNOON_ID, USER_ID)

    expect(repository.saveExtraction).toHaveBeenCalledWith(
      event,
      AFTERNOON_ID,
      expect.objectContaining({
        tomorrowPlan: ['Hincado bloque 3'],
        weather: 'lluvia',
        safetyTopic: 'trabajo en alturas',
      }),
      expect.any(Number),
    )
    expect(outcome.covered).toContain(ChecklistItem.PLAN)
  })

  it('neither downloads the photos nor shows them to Claude: nothing is read from them', async () => {
    holds(
      report(MORNING_ID, ReportMoment.MORNING, {
        media: [voiceNote('note-1', 'Arrancamos con el hincado de MG2.'), photo('p1'), photo('p2')],
      }),
    )
    claudeAnswers({ cubiertos: ['trabajo'] })

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(repository.downloadReportMedia).not.toHaveBeenCalled()
    const [message] = create.mock.calls[0]?.[0].messages ?? []
    expect(message?.content).toEqual(expect.stringContaining('Arrancamos con el hincado de MG2.'))
    expect(JSON.stringify(message)).not.toMatch(/"image"|Fotos/)
    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
  })

  it('tells Claude which part of the day the report was written in', async () => {
    holds(
      report(MIDDAY_ID, ReportMoment.MIDDAY, {
        media: [voiceNote('note-1', 'Seguimos con los postes.')],
      }),
    )
    claudeAnswers({ cubiertos: ['trabajo'] })

    await reviewReport(event, MIDDAY_ID, USER_ID)

    expect(JSON.stringify(create.mock.calls[0]?.[0].messages)).toContain('Reporte: Mediodía')
  })

  it('gives Claude a deadline of its own', async () => {
    holds(
      report(MORNING_ID, ReportMoment.MORNING, {
        media: [voiceNote('note-1', 'Somos doce de Construyendo.')],
      }),
    )
    claudeAnswers({ cubiertos: ['asistencia'] })

    await reviewReport(event, MORNING_ID, USER_ID)

    expect(modelAccess).toHaveBeenCalledWith(
      event,
      { anthropic: 'claude-sonnet-5-5', gateway: 'anthropic/claude-sonnet-5.5' },
      { timeout: 30_000, maxRetries: 0 },
    )
  })
})

describe('reports with nothing to extract', () => {
  /** Sent with the old form: typed data, never extracted, never reviewed, no voice notes. */
  const formMorning = () =>
    report(MORNING_ID, ReportMoment.MORNING, {
      crew: [{ company: 'Construyendo', role: 'Ayudante', count: 12 }],
      activities: [planned('Postes')],
    })

  const expectNothingWritten = () => {
    expect(modelAccess).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(repository.saveExtraction).not.toHaveBeenCalled()
    expect(repository.recordReviewFailure).not.toHaveBeenCalled()
  }

  it('never reads again a report sent with the old form', async () => {
    const morning = formMorning()
    holds(morning)

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(await ensureExtracted(event, [morning], USER_ID)).toBe(false)
    expectNothingWritten()
  })

  it('does not review photos alone: nothing has been said to check yet', async () => {
    const morning = report(MORNING_ID, ReportMoment.MORNING, { media: [photo('p1'), photo('p2')] })
    holds(morning)

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(outcome.missing).toEqual([])
    expect(await ensureExtracted(event, [morning], USER_ID)).toBe(false)
    expectNothingWritten()
  })

  it('does not read a report with nothing in it', async () => {
    const morning = report(MORNING_ID, ReportMoment.MORNING)
    holds(morning)

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(await ensureExtracted(event, [morning], USER_ID)).toBe(false)
    expectNothingWritten()
  })
})

describe('ensureExtracted', () => {
  it('reads each report that needs it, at any hour of the day', async () => {
    const morning = report(MORNING_ID, ReportMoment.MORNING, {
      media: [voiceNote('note-morning', 'Hoy vamos con los postes.')],
    })
    const midday = report(MIDDAY_ID, ReportMoment.MIDDAY, {
      media: [voiceNote('note-midday', 'Seguimos con los postes.')],
    })
    holds(morning, midday)
    claudeAnswers({ cubiertos: ['trabajo'] }, { cubiertos: ['trabajo'] })

    expect(await ensureExtracted(event, [morning, midday], USER_ID)).toBe(true)
    expect(savedIds()).toEqual([MORNING_ID, MIDDAY_ID])
  })

  it('leaves a day that was already read as it is', async () => {
    const morning = report(MORNING_ID, ReportMoment.MORNING, {
      extractedAt: '2026-11-30T13:00:00.000Z',
      reviewCount: 1,
    })
    const afternoon = report(AFTERNOON_ID, ReportMoment.AFTERNOON, {
      extractedAt: '2026-11-30T22:00:00.000Z',
      reviewCount: 1,
      media: [voiceNote('note-1', 'Los postes quedaron listos.')],
    })
    holds(morning, afternoon)

    expect(await ensureExtracted(event, [morning, afternoon], USER_ID)).toBe(false)
    expect(create).not.toHaveBeenCalled()
  })

  it('reviews each failing report once per pass', async () => {
    const morning = report(MORNING_ID, ReportMoment.MORNING, {
      media: [voiceNote('note-morning', 'Hoy vamos con los postes.')],
    })
    const afternoon = report(AFTERNOON_ID, ReportMoment.AFTERNOON, {
      media: [voiceNote('note-afternoon', 'Los postes quedaron listos.')],
    })
    holds(morning, afternoon)
    create.mockRejectedValue(new Error('Claude is overloaded'))

    expect(await ensureExtracted(event, [morning, afternoon], USER_ID)).toBe(true)

    expect(repository.recordReviewFailure.mock.calls.map(([, id]) => id)).toEqual([
      MORNING_ID,
      AFTERNOON_ID,
    ])
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('never keeps the day from being posted', async () => {
    const afternoon = report(AFTERNOON_ID, ReportMoment.AFTERNOON, {
      media: [voiceNote('note-1', 'Los postes quedaron listos.')],
    })
    holds(afternoon)
    repository.findPublishableReport.mockRejectedValue(new Error('Supabase is down'))

    await expect(ensureExtracted(event, [afternoon], USER_ID)).resolves.toBe(true)
  })
})

describe('a reply Claude gave that cannot be read', () => {
  const SPEECH = 'Somos doce de Construyendo y se cayó el muro norte.'
  const CUT_OFF = `{"personal": [{"empresa": "Construyendo"}, {"empresa": "${SPEECH}`
  const USAGE = { output_tokens: 4000, output_tokens_details: { thinking_tokens: 3900 } }

  function unreadable(text: string, stopReason = 'max_tokens'): void {
    create.mockResolvedValueOnce({
      content: [{ type: 'text', text }],
      stop_reason: stopReason,
      usage: USAGE,
    })
  }

  function morningWithNote(): void {
    holds(report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1', SPEECH)] }))
  }

  it('asks once more, and reviews with the second reply', async () => {
    morningWithNote()
    unreadable(CUT_OFF)
    claudeAnswers({ cubiertos: ['asistencia'] })

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(create).toHaveBeenCalledTimes(2)
    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(savedIds()).toEqual([MORNING_ID])
    expect(repository.recordReviewFailure).not.toHaveBeenCalled()
  })

  it("goes through the SDK's own option checks on the second call", async () => {
    morningWithNote()
    // Some time must have passed, so the retry's timeout is not a round number.
    const now = vi.spyOn(performance, 'now')
    now.mockImplementation(() => (fetched.mock.calls.length > 0 ? 1234.567 : 0))
    const answer = (text: string) =>
      Response.json({
        id: 'msg',
        type: 'message',
        role: 'assistant',
        model: 'claude-test',
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      })
    const fetched = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answer('no es json'))
      .mockResolvedValueOnce(answer(JSON.stringify({ cubiertos: ['asistencia'] })))
    modelAccess.mockResolvedValue({
      client: new RealAnthropic({ apiKey: 'test', maxRetries: 0, timeout: 30_000, fetch: fetched }),
      model: 'claude-test',
    })

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)
    now.mockRestore()

    expect(fetched).toHaveBeenCalledTimes(2)
    expect(outcome.status).toBe(ReviewStatus.REVIEWED)
    expect(vi.mocked(logger.error).mock.calls).toHaveLength(1)
  })

  it('gives the second call only the time the first one left', async () => {
    morningWithNote()
    unreadable(CUT_OFF)
    claudeAnswers({ cubiertos: ['asistencia'] })

    await reviewReport(event, MORNING_ID, USER_ID)

    const [first, second] = create.mock.calls.map(([, options]) => options)
    expect(first).toEqual({ timeout: 30_000 })
    expect(Number.isInteger(second?.timeout)).toBe(true)
    expect(second?.timeout).toBeLessThanOrEqual(30_000)
    expect(second?.timeout).toBeGreaterThan(8_000)
  })

  it('does not ask again when too little of the time is left', async () => {
    morningWithNote()
    // 25 s gone: 5 s left, under the minimum worth a second call.
    const now = vi
      .spyOn(performance, 'now')
      .mockImplementation(() => (create.mock.calls.length > 0 ? 25_000 : 0))
    unreadable(CUT_OFF)

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)
    now.mockRestore()

    expect(create).toHaveBeenCalledTimes(1)
    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
  })

  it('is unavailable after two unreadable replies, and says why without quoting them', async () => {
    morningWithNote()
    unreadable(CUT_OFF)
    unreadable('No puedo ayudarte con eso.', 'end_turn')

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(create).toHaveBeenCalledTimes(2)
    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
    expect(repository.saveExtraction).not.toHaveBeenCalled()
    expect(repository.recordReviewFailure).toHaveBeenCalledTimes(1)

    const logged = vi.mocked(logger.error).mock.calls.map(([, err]) => String(err))
    expect(logged).toHaveLength(2)
    expect(logged[0]).toContain('attempt 1')
    expect(logged[0]).toContain('stage not_json')
    expect(logged[0]).toContain('stop_reason max_tokens')
    expect(logged[0]).toContain(`${CUT_OFF.length} chars`)
    expect(logged[0]).toContain('output_tokens 4000')
    expect(logged[0]).toContain('thinking_tokens 3900')
    expect(logged[1]).toContain('stage no_braces')
    expect(logged[1]).toContain('stop_reason end_turn')
    for (const line of logged) expect(line).not.toContain(SPEECH)
  })

  it('does not ask again after an error', async () => {
    morningWithNote()
    create.mockRejectedValueOnce(new Error('timeout'))

    const outcome = await reviewReport(event, MORNING_ID, USER_ID)

    expect(create).toHaveBeenCalledTimes(1)
    expect(outcome.status).toBe(ReviewStatus.UNAVAILABLE)
  })
})

describe('the SST\'s and the storekeeper\'s reports', () => {
  /** What a request asks of Claude besides its words: the same for every type of report. */
  function settings(call: number) {
    const [body, options] = create.mock.calls[call]!
    const { system: _system, messages: _messages, ...rest } = body
    return { rest, options }
  }

  it('an SST report is read with its own points, through the same call: only the words change', async () => {
    holds(
      report(MORNING_ID, ReportMoment.MORNING, { media: [voiceNote('note-1')] }),
      report(AFTERNOON_ID, ReportMoment.MORNING, { reportType: ReportType.SAFETY, media: [voiceNote('note-2')] }),
    )
    transcribe.mockResolvedValue('Charla de trabajo en alturas con 22 personas. Sin incidentes.')
    claudeAnswers(
      { cubiertos: ['asistencia'] },
      { charla: 'Trabajo en alturas', asistentes: 22, notas: 'Seguridad: sin incidentes.', cubiertos: ['charla', 'incidentes'] },
    )

    await reviewReport(event, MORNING_ID, USER_ID)
    const outcome = await reviewReport(event, AFTERNOON_ID, USER_ID)

    const [site, safety] = create.mock.calls.map(([body]) => body)
    expect(site?.system).toBe(SITE_READER.systemPrompt)
    expect(safety?.system).toContain('reporte de seguridad')
    expect(JSON.stringify(safety?.messages)).toContain('- charla (Charla): La charla de hoy')
    expect(settings(1)).toEqual(settings(0))

    expect(repository.findOpenBlockers).toHaveBeenNthCalledWith(1, event, PROJECT_ID, MORNING_ID, SITE_REASONS)
    expect(repository.findOpenBlockers).toHaveBeenNthCalledWith(2, event, PROJECT_ID, AFTERNOON_ID, [
      VarianceReason.SAFETY_WORK,
    ])
    expect(repository.saveExtraction).toHaveBeenLastCalledWith(
      event,
      AFTERNOON_ID,
      expect.objectContaining({ safetyTopic: 'Trabajo en alturas', talkAttendees: 22, notes: 'Seguridad: sin incidentes.' }),
      expect.any(Number),
    )
    expect(outcome.covered).toEqual([SafetyPoint.TALK, SafetyPoint.INCIDENTS])
    expect(outcome.missing).toEqual([SafetyPoint.PROTECTION, SafetyPoint.HAZARDS, SafetyPoint.PENDING])
  })

  it('a store report closes nothing, and a silent one misses its own four points', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { reportType: ReportType.STORE, media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue('')

    const outcome = await reviewReport(event, AFTERNOON_ID, USER_ID)

    expect(outcome.inaudible).toBe(true)
    expect(outcome.missing).toEqual([
      StorePoint.MOVEMENTS,
      StorePoint.RUNNING_LOW,
      StorePoint.EXPECTED,
      StorePoint.ISSUES,
    ])
    expect(repository.findOpenBlockers).toHaveBeenCalledWith(event, PROJECT_ID, AFTERNOON_ID, [])
  })

  it('a review that could not be done marks nothing, whatever the report\'s list', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { reportType: ReportType.SAFETY, residentText: 'Todo en orden' }))
    modelAccess.mockResolvedValue(null)

    const outcome = await reviewReport(event, AFTERNOON_ID, USER_ID)
    expect(outcome).toMatchObject({ status: ReviewStatus.UNAVAILABLE, covered: [], missing: [] })
  })
})

describe('a review the database refuses for its blockers', () => {
  it('is recorded as a failed review: the saved report is never held back, and nothing throws', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { reportType: ReportType.SAFETY, media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue('Se corrigió lo de la zanja.')
    claudeAnswers({ pendientes_resueltos: [], cubiertos: ['pendientes'] })
    // The blockers' rule refuses what the review would write (PostgREST answers it as a bad request).
    repository.saveExtraction.mockRejectedValue(apiError('BAD_REQUEST', 'El servidor no aceptó los datos del reporte.'))

    const outcome = await reviewReport(event, AFTERNOON_ID, USER_ID)

    expect(outcome).toMatchObject({ status: ReviewStatus.UNAVAILABLE, covered: [], missing: [] })
    expect(repository.recordReviewFailure).toHaveBeenCalledWith(event, AFTERNOON_ID, expect.any(Number))
    expect(logger.error).toHaveBeenCalledWith('report-review', expect.anything())
  })

  it('a refusal for lack of access (author, 15-day window) is not a failed review: it goes up as before', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue('Terminamos el hincado.')
    claudeAnswers({ cubiertos: ['trabajo'] })
    repository.saveExtraction.mockRejectedValue(apiError('FORBIDDEN', 'No tienes acceso a este reporte.'))

    await expect(reviewReport(event, AFTERNOON_ID, USER_ID)).rejects.toMatchObject({ data: { status: 'FORBIDDEN' } })
    expect(repository.recordReviewFailure).not.toHaveBeenCalled()
  })

  it('a database that is down is still an error to try again, not a failed review', async () => {
    holds(report(AFTERNOON_ID, ReportMoment.AFTERNOON, { media: [voiceNote('note-1')] }))
    transcribe.mockResolvedValue('Terminamos el hincado.')
    claudeAnswers({ cubiertos: ['trabajo'] })
    repository.saveExtraction.mockRejectedValue(apiError('SERVER_ERROR', 'No pudimos guardar en este momento.'))

    await expect(reviewReport(event, AFTERNOON_ID, USER_ID)).rejects.toMatchObject({ data: { status: 'SERVER_ERROR' } })
    expect(repository.recordReviewFailure).not.toHaveBeenCalled()
  })
})
