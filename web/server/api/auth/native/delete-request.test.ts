import type { H3Event } from 'h3'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forbiddenError } from '~~/server/utils/api-error'
import deleteRequest from './delete-request.post'

// The person asks, from the account of her phone, for her account to be deleted: a thin door over the database function.

const access = vi.hoisted(() => ({ requestMyDeletion: vi.fn() }))
vi.mock('~~/server/utils/access-repository', () => access)

const setResponseHeader = vi.fn()
vi.stubGlobal('setResponseHeader', setResponseHeader)

const event = {
  context: { user: { id: 'device', role: '' }, accessToken: 'device-token' },
} as unknown as H3Event

beforeEach(() => {
  access.requestMyDeletion.mockReset()
  setResponseHeader.mockClear()
})

describe('POST /api/auth/native/delete-request', () => {
  it('answers the time of the request, kept out of every cache, with no body asked for', async () => {
    access.requestMyDeletion.mockResolvedValue('2026-12-05T10:00:00.000Z')

    await expect(deleteRequest(event)).resolves.toEqual({ requestedAt: '2026-12-05T10:00:00.000Z' })
    expect(access.requestMyDeletion).toHaveBeenCalledExactlyOnceWith(event)
    expect(setResponseHeader).toHaveBeenCalledWith(event, 'cache-control', 'no-store')
  })

  it('answers the same on every repeat: the first time is the database’s to keep', async () => {
    access.requestMyDeletion.mockResolvedValue('2026-12-05T10:00:00.000Z')

    const first = await deleteRequest(event)
    const again = await deleteRequest(event)
    expect(again).toEqual(first)
  })

  it('an account bound to no active person is the 403 the database says, with its reason', async () => {
    access.requestMyDeletion.mockRejectedValue(forbiddenError('Esta cuenta no está ligada a una persona activa.', { reason: 'not_bound' }))

    const error = await deleteRequest(event).catch((err: unknown) => err)
    expect(isError(error) && error.statusCode).toBe(403)
    expect(isError(error) && error.data).toMatchObject({ payload: { reason: 'not_bound' } })
  })

  it('without a session there is nobody to ask for', async () => {
    const none = { context: {} } as unknown as H3Event
    const error = await deleteRequest(none).catch((err: unknown) => err)
    expect(isError(error) && error.statusCode).toBe(401)
    expect(access.requestMyDeletion).not.toHaveBeenCalled()
  })
})
