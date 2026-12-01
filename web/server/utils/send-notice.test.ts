import type { H3Event } from 'h3'
import type { NewNotice } from '~/features/notices/schemas'
import type * as Discord from '~~/server/utils/discord'
import type * as Repository from '~~/server/utils/notices-repository'
import type * as ReportsRepository from '~~/server/utils/reports-repository'
import type * as Transcription from '~~/server/utils/transcription'
import type * as WebPush from '~~/server/utils/web-push'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NoticeKind } from '~/features/notices/types'
import { PushResult } from '~~/server/utils/web-push'
import { publishNotice, sendNotice } from '~~/server/utils/send-notice'

// Sending a notice or an office report: saved, rung on the recipients' phones,
// and posted to each chosen project's Discord thread. The database is a
// stand-in that keeps what is saved and recorded; Discord, Groq and the push
// services are stand-ins too.

const repository = vi.hoisted(() => ({
  createNotice: vi.fn<typeof Repository.createNotice>(),
  noticePushTargets: vi.fn<typeof Repository.noticePushTargets>(),
  uploadNoticeAudio: vi.fn<typeof Repository.uploadNoticeAudio>(),
  downloadNoticeAudio: vi.fn<typeof Repository.downloadNoticeAudio>(),
  findNoticeToPublish: vi.fn<typeof Repository.findNoticeToPublish>(),
  markNoticePosted: vi.fn<typeof Repository.markNoticePosted>(),
}))
vi.mock('~~/server/utils/notices-repository', () => repository)

const reports = vi.hoisted(() => ({
  forgetPushSubscription: vi.fn<typeof ReportsRepository.forgetPushSubscription>(),
}))
vi.mock('~~/server/utils/reports-repository', () => reports)

const discord = vi.hoisted(() => ({
  postToThread: vi.fn<typeof Discord.postToThread>(),
  isDiscordConfigured: vi.fn<typeof Discord.isDiscordConfigured>(),
}))
vi.mock('~~/server/utils/discord', async (importOriginal) => ({
  ...(await importOriginal<typeof Discord>()),
  ...discord,
}))

const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn<typeof Transcription.transcribe>() }))
vi.mock('~~/server/utils/transcription', () => ({ transcribe }))

const { sendPush } = vi.hoisted(() => ({ sendPush: vi.fn<typeof WebPush.sendPush>() }))
vi.mock('~~/server/utils/web-push', async (importOriginal) => ({
  ...(await importOriginal<typeof WebPush>()),
  sendPush,
}))

// Silenced: the failure cases log on purpose.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const KAROL = '5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const NOTICE = '3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const MAGANGUE = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const GALAPA = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'
const GIRON = '9e0f1a2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b'
const THREADS: Record<string, string | null> = {
  [MAGANGUE]: '1384510618622758952',
  [GALAPA]: '1465474555522060471',
  [GIRON]: null,
}

const HEADER = '🏢 **Reporte de oficina** — Karol Domínguez · lunes 30 de noviembre'

const event = {
  context: { user: { id: KAROL }, accessToken: 'token' },
} as unknown as H3Event

// ─── The stand-in database ───────────────────────────────────────────────────

let stored: Repository.NoticeToPublish | null

function report(overrides: Partial<NewNotice> = {}): NewNotice {
  return {
    id: NOTICE,
    kind: NoticeKind.OFFICE_REPORT,
    body: 'Se pagó el anticipo del tracker.',
    projectIds: [MAGANGUE, GALAPA],
    hasAudio: false,
    ...overrides,
  }
}

function audio(): { data: Blob; mime: string; extension: string } {
  return { data: new Blob(['voz'], { type: 'audio/webm' }), mime: 'audio/webm', extension: 'webm' }
}

function phone(name: string) {
  return {
    endpoint: `https://push.test/${name}`,
    keys: { p256dh: `llave-${name}`, auth: `auth-${name}` },
  }
}

let messages: number

beforeEach(() => {
  for (const mock of [
    ...Object.values(repository),
    ...Object.values(reports),
    ...Object.values(discord),
    transcribe,
    sendPush,
  ]) {
    mock.mockReset()
  }
  stored = null
  messages = 0

  repository.createNotice.mockImplementation(async (_event, notice) => {
    const created = stored === null
    stored ??= {
      id: notice.id,
      kind: notice.kind,
      authorId: KAROL,
      authorName: 'Karol Domínguez',
      body: notice.body,
      createdAt: '2026-11-30T20:00:00.000Z',
      audioPath: notice.audioPath,
      projects: (notice.projectIds ?? []).map((projectId) => ({
        projectId,
        threadId: THREADS[projectId] ?? null,
        discordMessageId: null,
      })),
    }
    return { id: stored.id, authorName: stored.authorName, recipients: 3, created }
  })
  repository.findNoticeToPublish.mockImplementation(async () =>
    stored ? structuredClone(stored) : null,
  )
  repository.markNoticePosted.mockImplementation(
    async (_event, _noticeId, projectId, messageId) => {
      const project = stored?.projects.find((item) => item.projectId === projectId)
      if (project && project.discordMessageId === null) project.discordMessageId = messageId
    },
  )
  repository.noticePushTargets.mockResolvedValue([])
  repository.uploadNoticeAudio.mockResolvedValue()
  repository.downloadNoticeAudio.mockResolvedValue(new Blob(['voz guardada']))
  reports.forgetPushSubscription.mockResolvedValue()
  discord.isDiscordConfigured.mockReturnValue(true)
  discord.postToThread.mockImplementation(async (_event, _thread, content) => ({
    id: `${1600000000000000000n + BigInt(++messages)}`,
    content,
  }))
  transcribe.mockResolvedValue('Se pagó el anticipo del tracker.')
  sendPush.mockResolvedValue(PushResult.SENT)
})

async function statusOf(promise: Promise<unknown>): Promise<number> {
  try {
    await promise
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

describe('sendNotice', () => {
  it("posts to every chosen project's thread and records each", async () => {
    await expect(sendNotice(event, report(), null)).resolves.toEqual({
      id: NOTICE,
      recipients: 3,
      pushed: 0,
      posted: 2,
      projects: 2,
      threadless: 0,
    })

    expect(discord.postToThread).toHaveBeenCalledTimes(2)
    expect(discord.postToThread).toHaveBeenCalledWith(
      event,
      THREADS[MAGANGUE],
      `${HEADER}\nSe pagó el anticipo del tracker.`,
      [],
      `notice:${NOTICE}:${MAGANGUE}`,
    )
    expect(discord.postToThread).toHaveBeenCalledWith(
      event,
      THREADS[GALAPA],
      `${HEADER}\nSe pagó el anticipo del tracker.`,
      [],
      `notice:${NOTICE}:${GALAPA}`,
    )
    expect(stored?.projects.map((project) => project.discordMessageId)).toEqual([
      expect.stringMatching(/^\d+$/),
      expect.stringMatching(/^\d+$/),
    ])
  })

  it('a project without a thread is counted, not an error', async () => {
    await expect(
      sendNotice(event, report({ projectIds: [MAGANGUE, GIRON] }), null),
    ).resolves.toMatchObject({ posted: 1, projects: 2, threadless: 1 })

    expect(discord.postToThread).toHaveBeenCalledOnce()
    expect(stored?.projects.find((p) => p.projectId === GIRON)?.discordMessageId).toBeNull()
  })

  it('a project without a thread is told apart from a post that failed', async () => {
    discord.postToThread.mockImplementation(async (_event, thread, content) => {
      if (thread === THREADS[GALAPA]) throw new Error('Discord is down')
      return { id: '1600000000000000001', content }
    })

    const delivery = await sendNotice(
      event,
      report({ projectIds: [MAGANGUE, GALAPA, GIRON] }),
      null,
    )

    // Magangué went out; Galapa failed (retry it); Girón has no thread (nothing to retry).
    expect(delivery).toMatchObject({ posted: 1, projects: 3, threadless: 1 })
  })

  it('Discord failing does not fail the notice', async () => {
    discord.postToThread.mockImplementation(async (_event, thread, content) => {
      if (thread === THREADS[GALAPA]) throw new Error('Discord is down')
      return { id: '1600000000000000001', content }
    })

    await expect(sendNotice(event, report(), null)).resolves.toEqual({
      id: NOTICE,
      recipients: 3,
      pushed: 0,
      posted: 1,
      projects: 2,
      threadless: 0,
    })
    expect(stored?.projects.find((p) => p.projectId === GALAPA)?.discordMessageId).toBeNull()
  })

  it('a post that cannot be recorded is not counted as out', async () => {
    repository.markNoticePosted.mockRejectedValue(new Error('Supabase is down'))

    await expect(sendNotice(event, report(), null)).resolves.toMatchObject({
      posted: 0,
      projects: 2,
    })
  })

  it('an audio nobody could transcribe still goes out, as audio', async () => {
    for (const heard of [null, '', '   ']) {
      stored = null
      transcribe.mockResolvedValueOnce(heard)
      discord.postToThread.mockClear()

      await expect(
        sendNotice(event, report({ body: '', hasAudio: true }), audio()),
      ).resolves.toMatchObject({ posted: 2, projects: 2 })

      expect(repository.createNotice).toHaveBeenLastCalledWith(event, {
        id: NOTICE,
        kind: NoticeKind.OFFICE_REPORT,
        body: 'Reporte de oficina en audio.',
        projectIds: [MAGANGUE, GALAPA],
        audioPath: `${NOTICE}.webm`,
      })
      const [, , content, files] = discord.postToThread.mock.calls[0] ?? []
      expect(content).toBe(`${HEADER}\nReporte de oficina en audio.`)
      expect(files).toEqual([{ filename: 'reporte-de-oficina.webm', data: expect.any(Blob) }])
      expect(await files?.[0]?.data.text()).toBe('voz')
    }
    expect(repository.downloadNoticeAudio).not.toHaveBeenCalled()
  })

  it('uploads the audio first, then saves what it says, cut to 4000 characters', async () => {
    transcribe.mockResolvedValue('y'.repeat(5000))

    await sendNotice(event, report({ body: '', hasAudio: true }), audio())

    expect(repository.uploadNoticeAudio).toHaveBeenCalledWith(
      event,
      `${NOTICE}.webm`,
      expect.any(Blob),
      'audio/webm',
    )
    expect(repository.uploadNoticeAudio.mock.invocationCallOrder[0]).toBeLessThan(
      repository.createNotice.mock.invocationCallOrder[0] ?? 0,
    )
    expect(transcribe).toHaveBeenCalledWith(event, expect.any(Blob), `${NOTICE}.webm`)
    const body = repository.createNotice.mock.calls[0]?.[1].body ?? ''
    expect(Array.from(body)).toHaveLength(4000)
    expect(body.endsWith('…')).toBe(true)
  })

  it('an audio that did not go up saves nothing, so the office sends it again', async () => {
    repository.uploadNoticeAudio.mockRejectedValue(new Error('Storage is down'))

    await expect(sendNotice(event, report({ body: '', hasAudio: true }), audio())).rejects.toThrow()

    expect(repository.createNotice).not.toHaveBeenCalled()
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('rings every phone of its recipients and forgets the gone ones', async () => {
    const aviso = report({
      kind: NoticeKind.NOTICE,
      body: 'Mañana no hay ingreso antes de las 7:00.',
    })
    repository.noticePushTargets.mockResolvedValue([
      phone('ana'),
      phone('beto-viejo'),
      phone('fabio'),
    ])
    sendPush.mockImplementation(async (_event, target) =>
      target.endpoint.endsWith('ana')
        ? PushResult.SENT
        : target.endpoint.endsWith('viejo')
          ? PushResult.GONE
          : PushResult.FAILED,
    )

    await expect(sendNotice(event, aviso, null)).resolves.toMatchObject({ pushed: 1 })

    expect(repository.noticePushTargets).toHaveBeenCalledExactlyOnceWith(event, NOTICE)
    expect(sendPush).toHaveBeenCalledTimes(3)
    expect(sendPush).toHaveBeenCalledWith(event, phone('ana'), {
      title: 'Aviso de Karol',
      body: 'Mañana no hay ingreso antes de las 7:00.',
      url: '/',
      tag: `notice:${NOTICE}`,
    })
    expect(reports.forgetPushSubscription).toHaveBeenCalledExactlyOnceWith(
      event,
      'https://push.test/beto-viejo',
    )
  })

  it('rings an office report as one, by its sender', async () => {
    repository.noticePushTargets.mockResolvedValue([phone('ana')])

    await sendNotice(event, report(), null)

    expect(sendPush).toHaveBeenCalledWith(
      event,
      phone('ana'),
      expect.objectContaining({ title: 'Reporte de oficina de Karol' }),
    )
  })

  it('never fails a notice because the phones could not be reached', async () => {
    repository.noticePushTargets.mockRejectedValue(new Error('Supabase is down'))

    await expect(sendNotice(event, report(), null)).resolves.toMatchObject({
      id: NOTICE,
      recipients: 3,
      pushed: 0,
    })
  })

  it('still counts what reached the phones when a gone one cannot be forgotten', async () => {
    repository.noticePushTargets.mockResolvedValue([phone('ana'), phone('beto-viejo')])
    sendPush.mockImplementation(async (_event, target) =>
      target.endpoint.endsWith('ana') ? PushResult.SENT : PushResult.GONE,
    )
    reports.forgetPushSubscription.mockRejectedValue(new Error('Supabase is down'))

    await expect(sendNotice(event, report(), null)).resolves.toMatchObject({ pushed: 1 })
  })

  it('the same id again rings no phone twice and posts only what is missing', async () => {
    repository.noticePushTargets.mockResolvedValue([phone('ana')])
    discord.postToThread.mockImplementationOnce(async () => {
      throw new Error('Discord is down')
    })
    await sendNotice(event, report(), null)
    sendPush.mockClear()
    discord.postToThread.mockClear()

    await expect(sendNotice(event, report(), null)).resolves.toMatchObject({
      pushed: 0,
      posted: 2,
      projects: 2,
    })
    expect(sendPush).not.toHaveBeenCalled()
    expect(discord.postToThread).toHaveBeenCalledOnce()
  })

  it('a notice to «Todos» goes to no thread', async () => {
    await expect(
      sendNotice(event, report({ kind: NoticeKind.NOTICE, projectIds: null }), null),
    ).resolves.toMatchObject({ posted: 0, projects: 0, threadless: 0 })
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('without Discord set up, nothing is posted and nothing fails', async () => {
    discord.isDiscordConfigured.mockReturnValue(false)

    await expect(sendNotice(event, report(), null)).resolves.toMatchObject({
      posted: 0,
      projects: 2,
    })
    expect(discord.postToThread).not.toHaveBeenCalled()
  })
})

describe('publishNotice', () => {
  it('publish again posts only where it is missing', async () => {
    discord.postToThread.mockImplementationOnce(async () => {
      throw new Error('Discord is down')
    })
    await sendNotice(event, report({ body: '', hasAudio: true }), audio())
    discord.postToThread.mockClear()

    await expect(publishNotice(event, NOTICE, KAROL)).resolves.toEqual({
      posted: 2,
      projects: 2,
      threadless: 0,
    })

    expect(discord.postToThread).toHaveBeenCalledOnce()
    const [, thread, , files, key] = discord.postToThread.mock.calls[0] ?? []
    expect(thread).toBe(THREADS[MAGANGUE])
    expect(key).toBe(`notice:${NOTICE}:${MAGANGUE}`)
    // The audio comes back from storage, once.
    expect(repository.downloadNoticeAudio).toHaveBeenCalledExactlyOnceWith(event, `${NOTICE}.webm`)
    expect(await files?.[0]?.data.text()).toBe('voz guardada')
  })

  it('posts nothing when every project already has it', async () => {
    await sendNotice(event, report(), null)
    discord.postToThread.mockClear()

    await expect(publishNotice(event, NOTICE, KAROL)).resolves.toEqual({
      posted: 2,
      projects: 2,
      threadless: 0,
    })
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('a long office report goes out cut, with the whole text attached', async () => {
    await sendNotice(event, report({ body: 'z'.repeat(4000) }), null)

    const [, , content, files] = discord.postToThread.mock.calls[0] ?? []
    expect(content?.length).toBeLessThanOrEqual(2000)
    expect(files?.map((file) => file.filename)).toEqual(['reporte-de-oficina.txt'])
    expect(await files?.[0]?.data.text()).toBe('z'.repeat(4000))
  })

  it('a project without a thread is not retried: there is nothing to post to', async () => {
    await sendNotice(event, report({ projectIds: [GIRON] }), null)
    discord.postToThread.mockClear()

    await expect(publishNotice(event, NOTICE, KAROL)).resolves.toEqual({
      posted: 0,
      projects: 1,
      threadless: 1,
    })
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('once the project has its thread, «Reintentar» posts there', async () => {
    await sendNotice(event, report({ projectIds: [MAGANGUE, GIRON] }), null)
    discord.postToThread.mockClear()
    const giron = stored?.projects.find((project) => project.projectId === GIRON)
    if (giron) giron.threadId = '1500000000000077777'

    await expect(publishNotice(event, NOTICE, KAROL)).resolves.toEqual({
      posted: 2,
      projects: 2,
      threadless: 0,
    })
    expect(discord.postToThread).toHaveBeenCalledExactlyOnceWith(
      event,
      '1500000000000077777',
      `${HEADER}\nSe pagó el anticipo del tracker.`,
      [],
      `notice:${NOTICE}:${GIRON}`,
    )
  })

  it('a notice from before office reports goes to no thread, whatever is asked', async () => {
    // The repository leaves out the projects of a notice no thread was to get.
    stored = {
      id: NOTICE,
      kind: NoticeKind.NOTICE,
      authorId: KAROL,
      authorName: 'Karol Domínguez',
      body: 'Un aviso de la semana pasada.',
      createdAt: '2026-11-23T20:00:00.000Z',
      audioPath: null,
      projects: [],
    }

    await expect(publishNotice(event, NOTICE, KAROL)).resolves.toEqual({
      posted: 0,
      projects: 0,
      threadless: 0,
    })
    expect(discord.postToThread).not.toHaveBeenCalled()
  })

  it('only its sender publishes it, and only one that exists', async () => {
    await sendNotice(event, report(), null)

    expect(await statusOf(publishNotice(event, NOTICE, 'otra-persona'))).toBe(403)
    stored = null
    expect(await statusOf(publishNotice(event, NOTICE, KAROL))).toBe(404)
  })
})
