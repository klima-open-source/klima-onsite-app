import type { H3Event } from 'h3'
import type { StoredMediaRef } from '~~/server/utils/report-media'
import type * as Transcription from '~~/server/utils/transcription'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDownloader, ensureTranscripts } from '~~/server/utils/report-media'

// Groq is a stand-in that answers when the test says so, to see how many notes
// are being transcribed at once. Where files are read from and where their text is
// kept are ports, and these are the ones of the test: the same ones for any report.

const ports = vi.hoisted(() => ({
  download: vi.fn<(storagePath: string) => Promise<Blob>>(),
  saveTranscript: vi.fn<(mediaId: string, text: string) => Promise<void>>(),
}))

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn<typeof Transcription.transcribe>() }))
vi.mock('~~/server/utils/transcription', () => ({ transcribe }))

const event = { context: {} } as H3Event

function voiceNote(id: string, transcript: string | null = null): StoredMediaRef {
  return { id, storagePath: `project/report/${id}.webm`, transcript }
}

const download = async (media: StoredMediaRef) => new Blob([media.id])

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

    const texts = ensureTranscripts(event, notes, download, ports)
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
    expect(ports.saveTranscript.mock.calls.map(([id, text]) => [id, text])).toEqual(
      expect.arrayContaining([
        ['n1', 'uno'],
        ['n3', 'tres'],
        ['n4', ''],
        ['n5', 'cinco'],
      ]),
    )
    expect(ports.saveTranscript).toHaveBeenCalledTimes(4)
  })

  it('never transcribes a note twice', async () => {
    const texts = await ensureTranscripts(event, [voiceNote('n1', 'ya estaba')], download, ports)

    expect(texts).toEqual(['ya estaba'])
    expect(transcribe).not.toHaveBeenCalled()
  })
})

describe('createDownloader', () => {
  it('reads each file once, from the path the port is given', async () => {
    ports.download.mockImplementation(async (path) => new Blob([path]))
    const downloadOnce = createDownloader(ports)
    const note = voiceNote('n1')

    const [first, second] = await Promise.all([downloadOnce(note), downloadOnce(note)])

    expect(first).toBe(second)
    expect(ports.download).toHaveBeenCalledTimes(1)
    expect(ports.download).toHaveBeenCalledWith('project/report/n1.webm')
  })
})

