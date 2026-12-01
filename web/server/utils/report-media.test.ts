import type { H3Event } from 'h3'
import type * as Repository from '~~/server/utils/reports-repository'
import type * as Transcription from '~~/server/utils/transcription'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MediaKind } from '~/features/reports/types'
import { ensureTranscripts } from '~~/server/utils/report-media'

// Groq is a stand-in that answers when the test says so, to see how many notes
// are being transcribed at once.

const repository = vi.hoisted(() => ({
  downloadReportMedia: vi.fn<typeof Repository.downloadReportMedia>(),
  saveTranscript: vi.fn<typeof Repository.saveTranscript>(),
}))
vi.mock('~~/server/utils/reports-repository', () => repository)

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn<typeof Transcription.transcribe>() }))
vi.mock('~~/server/utils/transcription', () => ({ transcribe }))

const event = { context: {} } as H3Event

function voiceNote(id: string, transcript: string | null = null): Repository.StoredMedia {
  return {
    id,
    kind: MediaKind.AUDIO,
    storagePath: `project/report/${id}.webm`,
    mime: 'audio/webm',
    discordMessageId: null,
    transcript,
    posts: [],
  }
}

const download = async (media: Repository.StoredMedia) => new Blob([media.id])

beforeEach(() => {
  vi.resetAllMocks()
})

describe('ensureTranscripts', () => {
  it('transcribes up to three notes at a time and keeps their order', async () => {
    const notes = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => voiceNote(id))
    const answers = new Map<string, (text: string | null) => void>()
    let inFlight = 0
    let mostInFlight = 0
    transcribe.mockImplementation(async (_event, _audio, filename) => {
      inFlight += 1
      mostInFlight = Math.max(mostInFlight, inFlight)
      const text = await new Promise<string | null>((resolve) => answers.set(filename, resolve))
      inFlight -= 1
      return text
    })

    const texts = ensureTranscripts(event, notes, download)
    await vi.waitFor(() => expect(answers.size).toBe(3))
    // Answered out of order; one fails, and is left out to be tried again next time.
    answers.get('n3.webm')?.('tres')
    answers.get('n1.webm')?.('uno')
    await vi.waitFor(() => expect(answers.size).toBe(5))
    answers.get('n2.webm')?.(null)
    answers.get('n5.webm')?.('cinco')
    answers.get('n4.webm')?.('')

    expect(await texts).toEqual(['uno', 'tres', '', 'cinco'])
    expect(mostInFlight).toBe(3)
    expect(repository.saveTranscript.mock.calls.map(([, id, text]) => [id, text])).toEqual(
      expect.arrayContaining([
        ['n1', 'uno'],
        ['n3', 'tres'],
        ['n4', ''],
        ['n5', 'cinco'],
      ]),
    )
    expect(repository.saveTranscript).toHaveBeenCalledTimes(4)
  })

  it('never transcribes a note twice', async () => {
    const texts = await ensureTranscripts(event, [voiceNote('n1', 'ya estaba')], download)

    expect(texts).toEqual(['ya estaba'])
    expect(transcribe).not.toHaveBeenCalled()
  })
})
