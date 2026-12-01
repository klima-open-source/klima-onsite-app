import type { H3Event } from 'h3'
import type * as Supabase from '~~/server/utils/supabase'
import { isError } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canWriteVisit,
  recordVisitReviewFailure,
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

beforeEach(() => {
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

  it('proving the author is the technician\'s own call: no other token is passed', async () => {
    supabase.supabaseRequest.mockResolvedValue(true)

    await expect(canWriteVisit(event, VISIT)).resolves.toBe(true)

    expect(lastRequest().path).toBe('/rpc/can_write_visit')
    expect(lastRequest().request?.accessToken).toBeUndefined()
  })

  it('a refusal to a token that is not the robot\'s is a 403 in words that name nothing', async () => {
    supabase.supabaseRequest.mockImplementation(async (_event, _api, _path, request) => {
      const err = Object.assign(new FetchError('refused'), {
        response: { status: 403 },
        data: { message: 'Solo el servidor puede agregar una revisión.' },
      })
      if (request?.tolerate?.(err)) return null
      throw err
    })

    const refused = await recordVisitReviewFailure(event, 'otro', VISIT, 1).catch((err: unknown) => err)

    expect(isError(refused) && refused.statusCode).toBe(403)
  })
})
