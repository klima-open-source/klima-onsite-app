import type Anthropic from '@anthropic-ai/sdk'
import type { H3Event } from 'h3'
import type * as Claude from '~~/server/utils/claude'
import type * as Repository from '~~/server/utils/inventory-repository'
import type * as Transcription from '~~/server/utils/transcription'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { InventoryUnit, MovementKind, UnreadableReason } from '~/features/inventory/types'
import { readDictation } from '~~/server/utils/inventory-review'

// How a dictation is read: transcribed once and kept, read by Claude with the typed schema, saved whole and marked
// read, and what happens when a stage cannot be done now. Supabase, Groq and Claude are stand-ins; the prompt and the
// parser are the real ones. A live call is never made.

const repository = vi.hoisted(() => ({
  findDictation: vi.fn<typeof Repository.findDictation>(),
  saveDictationTranscript: vi.fn<typeof Repository.saveDictationTranscript>(),
  listKnownItems: vi.fn<typeof Repository.listKnownItems>(),
  saveProposals: vi.fn<typeof Repository.saveProposals>(),
  claimDictationRead: vi.fn<typeof Repository.claimDictationRead>(),
  releaseDictationRead: vi.fn<typeof Repository.releaseDictationRead>(),
  giveUpDictation: vi.fn<typeof Repository.giveUpDictation>(),
}))
vi.mock('~~/server/utils/inventory-repository', () => repository)

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn<typeof Transcription.transcribe>() }))
vi.mock('~~/server/utils/transcription', () => ({ transcribe }))

const { modelAccess, create } = vi.hoisted(() => ({
  modelAccess: vi.fn<typeof Claude.modelAccess>(),
  create: vi.fn<
    (body: Anthropic.MessageCreateParamsNonStreaming, options?: { timeout: number }) => Promise<unknown>
  >(),
}))
vi.mock('~~/server/utils/claude', async (importOriginal) => ({
  ...(await importOriginal<typeof Claude>()),
  modelAccess,
}))

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const ID = '50000000-0000-4000-8000-000000000001'
const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const event = { context: {} } as H3Event
const dictation = { id: ID, projectName: '0054 Magangué Occidente', spokenOn: '2026-12-03' }
const audio = new Blob(['x'], { type: 'audio/mp4' })

const SAID = 'Llegaron 40 paneles, salieron 12 para la mesa 3 y devolvieron 2 rollos de cable.'

function message(text: string, stop: Anthropic.StopReason = 'end_turn') {
  return {
    stop_reason: stop,
    content: [{ type: 'text', text }],
    usage: { output_tokens: 90 },
  }
}

const REPLY = JSON.stringify({
  movimientos: [
    { tipo: 'entrada', articulo: 'paneles', cantidad: 40, unidad: 'unidad' },
    { tipo: 'salida', articulo: 'paneles', cantidad: 12, unidad: 'unidad', lugar: 'mesa 3' },
    { tipo: 'devolucion', articulo: 'cable', cantidad: 2, unidad: 'rollo' },
  ],
})

function stored(over: Partial<Repository.Dictation> = {}): Repository.Dictation {
  return { id: ID, projectId: PROJECT, createdBy: 'u', transcript: null, readAt: null, ...over }
}

beforeEach(() => {
  vi.resetAllMocks()
  repository.findDictation.mockResolvedValue(stored())
  repository.listKnownItems.mockResolvedValue([])
  repository.saveProposals.mockResolvedValue(3)
  repository.claimDictationRead.mockResolvedValue(1)
  repository.releaseDictationRead.mockResolvedValue(undefined)
  repository.giveUpDictation.mockResolvedValue(true)
  repository.saveDictationTranscript.mockResolvedValue(undefined)
  transcribe.mockResolvedValue(SAID)
  modelAccess.mockResolvedValue({
    client: { messages: { create } } as unknown as Anthropic,
    model: 'claude-sonnet-5-5',
  })
  create.mockResolvedValue(message(REPLY))
})

describe('reading a dictation', () => {
  it('transcribes it, keeps the transcript, has Claude read it and saves three proposals whole', async () => {
    await readDictation(event, dictation, audio)

    expect(transcribe).toHaveBeenCalledWith(event, audio, `${ID}.m4a`)
    expect(repository.saveDictationTranscript).toHaveBeenCalledWith(event, ID, SAID)
    const [, , movements] = repository.saveProposals.mock.calls[0] ?? []
    expect(movements?.map((m) => [m.kind, m.quantity, m.unit, m.itemKey, m.place])).toEqual([
      [MovementKind.IN, 40, InventoryUnit.UNIT, 'panel', null],
      [MovementKind.OUT, 12, InventoryUnit.UNIT, 'panel', 'mesa 3'],
      [MovementKind.RETURN, 2, InventoryUnit.ROLL, 'cable', null],
    ])
  })

  it('calls the model as the report review does: the same model, one try, low effort, the dictation as data', async () => {
    repository.listKnownItems.mockResolvedValue([{ itemName: 'Panel', unit: InventoryUnit.UNIT, unitOther: null }])

    await readDictation(event, dictation, audio)

    const [body, options] = create.mock.calls[0] ?? []
    expect(body?.model).toBe('claude-sonnet-5-5')
    expect(body?.output_config).toEqual({ effort: 'low' })
    expect(body?.max_tokens).toBe(4000)
    expect(options).toEqual({ timeout: 30_000 })
    const prompt = String(body?.messages[0]?.content)
    expect(prompt).toContain(`<dictado>${SAID}</dictado>`)
    expect(prompt).toContain('- Panel (unidad)')
    expect(modelAccess).toHaveBeenCalledWith(event, expect.any(Object), { timeout: 30_000, maxRetries: 0 })
  })

  it('a transcript already kept is not paid for again', async () => {
    repository.findDictation.mockResolvedValue(stored({ transcript: SAID }))

    await readDictation(event, dictation, audio)

    expect(transcribe).not.toHaveBeenCalled()
    expect(repository.saveDictationTranscript).not.toHaveBeenCalled()
    expect(repository.saveProposals).toHaveBeenCalledTimes(1)
  })

  it('a dictation already read does nothing at all: a retry after a lost answer', async () => {
    repository.findDictation.mockResolvedValue(stored({ readAt: '2026-12-03T15:00:00Z' }))

    await readDictation(event, dictation, audio)

    expect(transcribe).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(repository.saveProposals).not.toHaveBeenCalled()
  })

  it('a dictation that is not stored is not read', async () => {
    repository.findDictation.mockResolvedValue(null)

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('a number the person did not say never reaches a proposal', async () => {
    transcribe.mockResolvedValue('Llegaron unos paneles')
    create.mockResolvedValue(message(JSON.stringify({ movimientos: [{ tipo: 'entrada', articulo: 'paneles', cantidad: 40 }] })))

    await readDictation(event, dictation, audio)

    expect(repository.saveProposals.mock.calls[0]?.[2][0]?.quantity).toBeNull()
  })
})

describe('what is not read', () => {
  it('noise or silence proposes nothing, asks Claude nothing and marks the dictation read', async () => {
    transcribe.mockResolvedValue('')

    await readDictation(event, dictation, audio)

    expect(create).not.toHaveBeenCalled()
    expect(repository.saveProposals).toHaveBeenCalledWith(event, ID, [])
  })

  it('speech with no movement in it proposes nothing and is read', async () => {
    create.mockResolvedValue(message(JSON.stringify({ sin_movimientos: true, movimientos: [] })))

    await readDictation(event, dictation, audio)

    expect(repository.saveProposals).toHaveBeenCalledWith(event, ID, [])
  })
})

describe('when a stage cannot be done now, the phone tries again', () => {
  it('a transcription that failed keeps nothing and asks for a retry', async () => {
    transcribe.mockResolvedValue(null)

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })
    expect(repository.saveProposals).not.toHaveBeenCalled()
  })

  it('no way into Claude asks for a retry, with the transcript kept', async () => {
    modelAccess.mockResolvedValue(null)

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })
    expect(repository.saveDictationTranscript).toHaveBeenCalled()
    expect(repository.saveProposals).not.toHaveBeenCalled()
  })

  it('a model that fails asks for a retry', async () => {
    create.mockRejectedValue(new Error('timeout'))

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })
    expect(repository.saveProposals).not.toHaveBeenCalled()
  })

  it('a refusal of the model asks for a retry', async () => {
    create.mockResolvedValue(message('', 'refusal'))

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })
  })

  it('an unreadable reply is asked for once more, and the second one is kept', async () => {
    create.mockResolvedValueOnce(message('no sé')).mockResolvedValueOnce(message(REPLY))

    await readDictation(event, dictation, audio)

    expect(create).toHaveBeenCalledTimes(2)
    expect(repository.saveProposals.mock.calls[0]?.[2]).toHaveLength(3)
  })

  it('two unreadable replies ask for a retry and save nothing', async () => {
    create.mockResolvedValue(message('no sé'))

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })
    expect(create).toHaveBeenCalledTimes(2)
    expect(repository.saveProposals).not.toHaveBeenCalled()
  })
})

describe('one reader, three tries', () => {
  it('claims the dictation before it pays for anything, and a second request for one being read never calls the model', async () => {
    repository.claimDictationRead.mockResolvedValue(0)

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })

    expect(transcribe).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(repository.saveProposals).not.toHaveBeenCalled()
    expect(repository.releaseDictationRead).not.toHaveBeenCalled()
  })

  it('a failed try lets go of its claim and asks the phone to try again, while there are tries left', async () => {
    repository.claimDictationRead.mockResolvedValue(2)
    create.mockRejectedValue(new Error('timeout'))

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })

    expect(repository.releaseDictationRead).toHaveBeenCalledWith(event, ID)
    expect(repository.giveUpDictation).not.toHaveBeenCalled()
  })

  it('the third failed try gives it up as unreadable, with the stage that failed, and answers as done', async () => {
    repository.claimDictationRead.mockResolvedValue(3)
    create.mockRejectedValue(new Error('timeout'))

    await expect(readDictation(event, dictation, audio)).resolves.toBeUndefined()

    expect(repository.giveUpDictation).toHaveBeenCalledWith(event, ID, UnreadableReason.READING)
    expect(repository.saveProposals).not.toHaveBeenCalled()
  })

  it('a third try that fails at the transcription says so', async () => {
    repository.claimDictationRead.mockResolvedValue(3)
    transcribe.mockResolvedValue(null)

    await expect(readDictation(event, dictation, audio)).resolves.toBeUndefined()

    expect(repository.giveUpDictation).toHaveBeenCalledWith(event, ID, UnreadableReason.TRANSCRIPTION)
  })

  it('a third try that works is a read like any other', async () => {
    repository.claimDictationRead.mockResolvedValue(3)

    await readDictation(event, dictation, audio)

    expect(repository.saveProposals).toHaveBeenCalledTimes(1)
    expect(repository.giveUpDictation).not.toHaveBeenCalled()
  })

  it('a try that the database refuses to give up (not its time) still asks for a retry', async () => {
    repository.claimDictationRead.mockResolvedValue(3)
    repository.giveUpDictation.mockResolvedValue(false)
    create.mockRejectedValue(new Error('timeout'))

    await expect(readDictation(event, dictation, audio)).rejects.toMatchObject({ statusCode: 500 })
  })
})
