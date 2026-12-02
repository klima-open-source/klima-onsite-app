import type { H3Event } from 'h3'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserRole } from '~/types/user'
import cancel from './cancel.post'

const repository = vi.hoisted(() => ({ cancelMyClaim: vi.fn() }))
vi.mock('~~/server/utils/people-repository', () => repository)

let headers: Record<string, string> = {}
const setResponseStatus = vi.fn()
vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => headers[name.toLowerCase()])
vi.stubGlobal('setResponseStatus', setResponseStatus)

const event = (signedIn: boolean) =>
  ({
    context: {
      user: signedIn ? { id: 'account-1', role: '' as UserRole } : null,
      accessToken: 'token',
    },
  }) as unknown as H3Event

async function statusOf(run: () => unknown): Promise<number> {
  try {
    await run()
    return 200
  } catch (err) {
    if (!isError(err)) throw err
    return err.statusCode
  }
}

beforeEach(() => {
  repository.cancelMyClaim.mockReset()
  setResponseStatus.mockReset()
  headers = { 'content-type': 'application/json' }
})

describe('POST /api/auth/native/claim/cancel', () => {
  it("withdraws the account's own claim and answers 204", async () => {
    const request = event(true)

    await expect(cancel(request)).resolves.toBeNull()
    expect(repository.cancelMyClaim).toHaveBeenCalledExactlyOnceWith(request)
    expect(setResponseStatus).toHaveBeenCalledWith(request, 204)
  })

  it('answers 401 without a session and 400 to a body that is not JSON, touching nothing', async () => {
    expect(await statusOf(() => cancel(event(false)))).toBe(401)
    headers = {}
    expect(await statusOf(() => cancel(event(true)))).toBe(400)
    expect(repository.cancelMyClaim).not.toHaveBeenCalled()
  })
})
