import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NoticeKind } from '~/features/notices/types'
import { findNoticeToPublish, listSentNotices } from '~~/server/utils/notices-repository'

// How notices are read back for Discord: which chosen projects a thread is to
// get them on, and how the list of sent ones counts what did not get there.
// Supabase is a stand-in answering as PostgREST does, embedded rows included.

const { supabaseRequest } = vi.hoisted(() => ({
  supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>(),
}))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  supabaseRequest,
}))

const KAROL = '5d2c1b0a-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const OLD = '1a2b3c4d-0000-4000-8000-000000000001'
const NEW = '1a2b3c4d-0000-4000-8000-000000000002'
const MAGANGUE = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091'
const GALAPA = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'
const GIRON = '9e0f1a2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b'
const THREAD = '1384510618622758952'

const event = { context: { accessToken: 'token' } } as unknown as H3Event

function project(
  projectId: string,
  expected: boolean,
  messageId: string | null,
  threadId: string | null,
) {
  return {
    project_id: projectId,
    discord_expected: expected,
    discord_message_id: messageId,
    projects: { discord_thread_id: threadId },
  }
}

/** An aviso sent before office reports: its projects were never to get a post. */
const oldNotice = {
  id: OLD,
  kind: NoticeKind.NOTICE,
  created_by: KAROL,
  author_name: 'Karol Domínguez',
  body: 'Aviso de la semana pasada.',
  created_at: '2026-11-23T15:00:00+00:00',
  audio_path: null,
  notice_projects: [project(MAGANGUE, false, null, THREAD), project(GIRON, false, null, null)],
}

/** An office report: out on Magangué, failed on Galapa, Girón has no thread. */
const newNotice = {
  id: NEW,
  kind: NoticeKind.OFFICE_REPORT,
  created_by: KAROL,
  author_name: 'Karol Domínguez',
  body: 'Se pagó el anticipo.',
  created_at: '2026-11-30T15:00:00+00:00',
  audio_path: null,
  notice_projects: [
    project(MAGANGUE, true, '1600000000000000001', THREAD),
    project(GALAPA, true, null, '1465474555522060471'),
    project(GIRON, true, null, null),
  ],
}

function status(id: string) {
  return {
    id,
    author_name: 'Karol Domínguez',
    body: 'x',
    created_at: '2026-11-30',
    recipients: 2,
    read: 0,
  }
}

beforeEach(() => {
  supabaseRequest.mockReset()
})

describe('listSentNotices', () => {
  it('never counts a notice from before office reports as missing on Discord', async () => {
    supabaseRequest.mockImplementation(async (_event, _api, path) =>
      path === '/rpc/notice_status' ? [status(NEW), status(OLD)] : [newNotice, oldNotice],
    )

    const [sentNew, sentOld] = await listSentNotices(event, KAROL)

    expect(sentOld).toMatchObject({
      id: OLD,
      unpostedProjects: 0,
      threadlessProjects: 0,
      mine: true,
    })
    // Galapa's post failed: «Reintentar». Girón has no thread: said apart, nothing to retry.
    expect(sentNew).toMatchObject({
      id: NEW,
      kind: NoticeKind.OFFICE_REPORT,
      unpostedProjects: 1,
      threadlessProjects: 1,
      mine: true,
    })
  })

  it('says whose they are', async () => {
    supabaseRequest.mockImplementation(async (_event, _api, path) =>
      path === '/rpc/notice_status' ? [status(NEW)] : [newNotice],
    )

    const [sent] = await listSentNotices(event, 'otra-persona')

    expect(sent?.mine).toBe(false)
  })
})

describe('findNoticeToPublish', () => {
  it('leaves out every project of a notice from before office reports', async () => {
    supabaseRequest.mockResolvedValue([oldNotice])

    await expect(findNoticeToPublish(event, OLD)).resolves.toMatchObject({ id: OLD, projects: [] })
  })

  it('hands over the projects a thread is to get it on, with their thread', async () => {
    supabaseRequest.mockResolvedValue([newNotice])

    const notice = await findNoticeToPublish(event, NEW)

    expect(notice?.projects).toEqual([
      { projectId: MAGANGUE, threadId: THREAD, discordMessageId: '1600000000000000001' },
      { projectId: GALAPA, threadId: '1465474555522060471', discordMessageId: null },
      { projectId: GIRON, threadId: null, discordMessageId: null },
    ])
  })

  it('reads a project the caller no longer sees as having no thread', async () => {
    supabaseRequest.mockResolvedValue([
      { ...newNotice, notice_projects: [{ ...project(GALAPA, true, null, null), projects: null }] },
    ])

    const notice = await findNoticeToPublish(event, NEW)

    expect(notice?.projects).toEqual([
      { projectId: GALAPA, threadId: null, discordMessageId: null },
    ])
  })
})
