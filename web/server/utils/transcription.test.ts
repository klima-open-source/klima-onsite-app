import type { H3Event } from 'h3'
import type { FetchResponse } from 'ofetch'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { transcribe } from '~~/server/utils/transcription'

// Whisper writes something over silence or machinery — "Gracias por ver el
// video", "Subtítulos realizados por la comunidad de Amara.org", or its own
// vocabulary prompt back. What it was unsure of, or is known to invent, must
// not reach the review as if the resident had said it.

const groq = vi.fn<(url: string, options: { body: FormData }) => Promise<unknown>>()
vi.stubGlobal('$fetch', groq)

const config = { ...useRuntimeConfig(), groqApiKey: 'groq-test-key' }
vi.stubGlobal('useRuntimeConfig', () => config)

// Silenced: the failure case logs on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const event = { context: {} } as H3Event
const note = new Blob(['audio'], { type: 'audio/webm' })

/** A segment as Groq's `verbose_json` sends it: `no_speech_prob` is 0 even over pure noise. */
function segment(text: string, avgLogprob: number) {
  return { text, avg_logprob: avgLogprob, no_speech_prob: 0 }
}

beforeEach(() => {
  groq.mockReset()
})

describe('transcribe', () => {
  it('keeps only what Whisper was sure it heard', async () => {
    // The live test's numbers (synthetic Spanish voices through the real APIs):
    // speech at −0.22 or higher, inventions at −0.48 or lower.
    groq.mockResolvedValue({
      text: ' Buenos días, somos doce. Gracias por ver el video.',
      segments: [
        segment(' Buenos días,', -0.07),
        segment(' somos doce.', -0.22),
        segment(' La riqueza de la minigrania solar.', -0.52),
      ],
    })

    expect(await transcribe(event, note, 'nota.webm')).toBe('Buenos días, somos doce.')
    expect(groq.mock.calls[0]?.[1].body.get('response_format')).toBe('verbose_json')
  })

  it('answers an empty text, not a failure, when Whisper only invented', async () => {
    groq.mockResolvedValue({
      text: ' Gracias por ver el video.',
      segments: [segment(' Gracias por ver el video.', -0.49)],
    })

    expect(await transcribe(event, note, 'nota.webm')).toBe('')
  })

  it('drops what Whisper is known to invent, even when it was sure of it', async () => {
    groq.mockResolvedValue({
      text: '…',
      segments: [
        segment(' Subtítulos realizados por la comunidad de Amara.org', -0.1),
        segment(' GRACIAS POR VER EL VIDEO', -0.12),
        segment(' Silencio.', -0.15),
      ],
    })

    expect(await transcribe(event, note, 'nota.webm')).toBe('')
  })

  it('drops a known invention only when it is the whole segment', async () => {
    groq.mockResolvedValue({
      text: '…',
      segments: [segment(' Hubo silencio en la obra por el paro de transporte.', -0.15)],
    })

    expect(await transcribe(event, note, 'nota.webm')).toBe(
      'Hubo silencio en la obra por el paro de transporte.',
    )
  })

  it('drops its vocabulary prompt said back, but not a few of its words said by the resident', async () => {
    groq.mockResolvedValue({
      text: '…',
      segments: [segment(' Hincado, tracker.', -0.1), segment(' Cajas MT y BT.', -0.12)],
    })
    expect(await transcribe(event, note, 'nota.webm')).toBe('Hincado, tracker. Cajas MT y BT.')

    const prompt = groq.mock.calls[0]?.[1].body.get('prompt')
    expect(prompt).toEqual(expect.any(String))
    groq.mockResolvedValue({
      text: '…',
      segments: [
        segment(` ${String(prompt)}`, -0.2),
        segment(' Reporte de obra de una minigranja solar:', -0.2),
        segment(' Hincado, tracker, inversores, shelter, cajas MT', -0.2),
      ],
    })
    expect(await transcribe(event, note, 'nota.webm')).toBe('')
  })

  it('falls back to the whole text when Groq sends no segments', async () => {
    groq.mockResolvedValue({ text: ' El hincado quedó terminado. ' })

    expect(await transcribe(event, note, 'nota.webm')).toBe('El hincado quedó terminado.')
  })

  it('answers null when the note could not be transcribed', async () => {
    groq.mockRejectedValue(new Error('Groq is down'))

    expect(await transcribe(event, note, 'nota.webm')).toBeNull()
  })

  // A file Groq refuses gets the same answer however often it is sent. As a
  // failure it would fail every review of the report, so the day would never
  // get its data; as a note with nothing heard, the review goes on with the
  // others and asks for this one again.
  it.each([
    [400, 'empty, too short or undecodable'],
    [413, 'too big'],
    [415, 'not a type it takes'],
    [422, 'unprocessable'],
  ])('answers an empty text when Groq refuses the file itself (%i: %s)', async (status) => {
    groq.mockRejectedValue(groqRefusal(status))

    expect(await transcribe(event, note, 'nota.webm')).toBe('')
  })

  it.each([
    [401, 'the key'],
    [403, 'the account'],
    [404, 'the model'],
    [408, 'a slow request'],
    [429, 'the rate limit'],
    [500, 'an outage'],
    [503, 'an outage'],
  ])('answers null for a refusal that is not about the file (%i: %s)', async (status) => {
    groq.mockRejectedValue(groqRefusal(status))

    expect(await transcribe(event, note, 'nota.webm')).toBeNull()
  })

  it('answers null when Groq does not answer in time', async () => {
    const timedOut = new FetchError('[POST] "https://api.groq.com": <no response>')
    timedOut.cause = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    groq.mockRejectedValue(timedOut)

    expect(await transcribe(event, note, 'nota.webm')).toBeNull()
  })
})

/** Groq's answer when it refuses a request, as ofetch hands it over. */
function groqRefusal(status: number): FetchError {
  const err = new FetchError(`[POST] "https://api.groq.com": ${status}`)
  err.options = { method: 'POST' }
  err.response = new Response(null, { status }) as FetchResponse<unknown>
  err.data = { error: { message: 'Refused.', type: 'invalid_request_error' } }
  return err
}
