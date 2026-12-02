import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '~/core/logger'
import {
  canWriteVisit,
  downloadVisitMedia,
  findVisitForReview,
  recordVisitMediaPosts,
  recordVisitPost,
  recordVisitReviewFailure,
  RobotRefusedError,
  saveVisitReview,
  saveVisitTranscript,
} from '~~/server/utils/visits-repository'
import type { VisitExtraction } from '~/features/visits/extraction'

// What the repository sends for what the SERVER derives, and with whose token. The database's side
// (the technician's own token is refused on all of these) is `supabase/tests/access.sql`.

const supabase = vi.hoisted(() => ({ supabaseRequest: vi.fn<typeof Supabase.supabaseRequest>() }))
vi.mock('~~/server/utils/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof Supabase>()),
  ...supabase,
}))

const event = { context: { accessToken: 'token-del-tecnico' } } as unknown as H3Event
const NOTHING: VisitExtraction = { motive: null, work: [], findings: [], equipment: [], people: [], notes: null }
const ROBOT = 'token-del-robot'
const VISIT = '6a3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e'
const NOTE = '8c5e4f3a-2b1c-4d0e-9f9a-8b7c6d5e4f3a'

function lastRequest() {
  const [, , path, request] = supabase.supabaseRequest.mock.calls.at(-1) ?? []
  return { path, request }
}

vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

beforeEach(() => {
  vi.mocked(logger.error).mockClear()
  supabase.supabaseRequest.mockReset()
  supabase.supabaseRequest.mockResolvedValue(null)
})

describe('what the server derives is written with the robot\'s token', () => {
  it('a transcript, a review and a failed review carry the robot\'s session, never the technician\'s', async () => {
    await saveVisitTranscript(event, ROBOT, NOTE, 'Cambié un fusible')
    expect(lastRequest()).toMatchObject({ path: '/rpc/save_visit_transcript', request: { accessToken: ROBOT } })

    await saveVisitReview(event, ROBOT, VISIT, NOTHING, [], 1200)
    expect(lastRequest()).toMatchObject({ path: '/rpc/apply_visit_review', request: { accessToken: ROBOT } })

    await recordVisitReviewFailure(event, ROBOT, VISIT, 30000)
    expect(lastRequest()).toMatchObject({ path: '/rpc/record_visit_review_failure', request: { accessToken: ROBOT } })

    expect(supabase.supabaseRequest).toHaveBeenCalledTimes(3)
  })

  it('where a post went is written with the robot\'s session, and the stored id is the answer', async () => {
    supabase.supabaseRequest.mockResolvedValue('1400000000000000001')
    await expect(recordVisitPost(event, ROBOT, VISIT, '1400000000000000002')).resolves.toBe('1400000000000000001')
    expect(lastRequest()).toMatchObject({
      path: '/rpc/record_visit_post',
      request: { accessToken: ROBOT, body: { p_visit_id: VISIT, p_message_id: '1400000000000000002' } },
    })

    supabase.supabaseRequest.mockResolvedValue(null)
    await recordVisitMediaPosts(event, ROBOT, [NOTE], '1400000000000000003')
    expect(lastRequest()).toMatchObject({
      path: '/rpc/record_visit_media_posts',
      request: { accessToken: ROBOT, body: { p_media_ids: [NOTE], p_message_id: '1400000000000000003' } },
    })
  })

  it('a robot refused when recording a post is the server\'s setup, not the author\'s doing', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), {
        response: { status: 403 },
        data: { message: 'Solo el servidor puede registrar una publicación.' },
      })
      if (request?.tolerate?.(err)) return null
      throw err
    })

    await expect(recordVisitPost(event, ROBOT, VISIT, '1')).rejects.toBeInstanceOf(RobotRefusedError)
    await expect(recordVisitMediaPosts(event, ROBOT, [NOTE], '1')).rejects.toBeInstanceOf(RobotRefusedError)
  })

  it('an answer that is not a message id is refused instead of passed on', async () => {
    supabase.supabaseRequest.mockResolvedValue('no-es-un-id')
    await expect(recordVisitPost(event, ROBOT, VISIT, '1')).rejects.toThrow()
  })

  it('proving the author is the technician\'s own call: no other token is passed', async () => {
    supabase.supabaseRequest.mockResolvedValue(true)

    await expect(canWriteVisit(event, VISIT)).resolves.toBe(true)

    expect(lastRequest().path).toBe('/rpc/can_write_visit')
    expect(lastRequest().request?.accessToken).toBeUndefined()
  })

  it('a refusal as not the robot, to a write the server made with the robot\'s session, is the server\'s setup: logged, never a 403 for the author', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), {
        response: { status: 403 },
        data: { message: 'Solo el servidor puede agregar una revisión.' },
      })
      if (request?.tolerate?.(err)) return null
      throw err
    })

    const refused = await recordVisitReviewFailure(event, ROBOT, VISIT, 1).catch((err: unknown) => err)

    expect(refused).toBeInstanceOf(RobotRefusedError)
    expect(isError(refused)).toBe(false)
    expect(logger.error).toHaveBeenCalledWith('visits', refused)
    expect(String((refused as Error).message)).not.toMatch(/abrió/)

    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), {
        response: { status: 403 },
        data: { message: 'Solo el servidor puede agregar una transcripción.' },
      })
      if (request?.tolerate?.(err)) return null
      throw err
    })
    await expect(saveVisitTranscript(event, ROBOT, NOTE, 'x')).rejects.toBeInstanceOf(RobotRefusedError)
  })

  it('a refusal of the 15 days, or of anything else, to the robot is still the author\'s words', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), {
        response: { status: 403 },
        data: { message: 'No puedes agregar una revisión a esa visita.' },
      })
      if (request?.tolerate?.(err)) return null
      throw err
    })

    const refused = await saveVisitReview(event, ROBOT, VISIT, NOTHING, [], 1).catch((err: unknown) => err)

    expect(isError(refused) && refused.statusCode).toBe(403)
    expect(logger.error).not.toHaveBeenCalled()
  })
})

describe('files that are gone, and closings nobody named', () => {
  it('a missing object is gone however Storage says it: a 404, or a 400 whose body says 404', async () => {
    for (const fault of [{ response: { status: 404 } }, { response: { status: 400 }, data: { statusCode: '404', error: 'not_found' } }]) {
      supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
        const err = Object.assign(new FetchError('missing'), fault)
        if (request?.tolerate?.(err)) return null
        throw err
      })

      await expect(downloadVisitMedia(event, `${VISIT}/${NOTE}.webm`)).rejects.toMatchObject({ statusCode: 404 })
    }
  })

  it('a failure that is not a missing object is still a try again', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('down'), { response: { status: 503 } })
      if (request?.tolerate?.(err)) return null
      throw err
    })

    await expect(downloadVisitMedia(event, `${VISIT}/${NOTE}.webm`)).rejects.toBeInstanceOf(FetchError)
  })

  it('a close reason the code does not know is read as the neutral, inferred one', async () => {
    const row = (reason: string) => ({
      visit: { id: VISIT, projectId: VISIT, openedAt: '2026-12-01T13:00:00Z', technicianName: 'Juan' },
      closing: { closedAt: '2026-12-01T15:00:00Z', reason },
      farm: { id: VISIT, code: '0054', name: 'Granja', discordThreadId: null },
      review: null,
      goodReview: null,
      text: null,
      textsReceivedAt: null,
      media: [],
      postedMessageId: null,
    })

    supabase.supabaseRequest.mockResolvedValue(row('algo_nuevo'))
    expect((await findVisitForReview(event, VISIT)).closing?.reason).toBe('siguiente_visita')
    supabase.supabaseRequest.mockResolvedValue(row('tecnico'))
    expect((await findVisitForReview(event, VISIT)).closing?.reason).toBe('tecnico')
  })
})
