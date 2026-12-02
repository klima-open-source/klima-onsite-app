import type { H3Event } from 'h3'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountStatus } from '~/features/people/types'
import type { UserRole } from '~/types/user'
import claimStatus from './claim-status.get'

// How a phone waiting for its approval asks where its claim stands without renewing its session.

const account = vi.hoisted(() => ({ loadAccountStatus: vi.fn() }))
vi.mock('~~/server/utils/account-repository', () => account)

let responseHeaders: Record<string, string> = {}
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: string) => {
  responseHeaders[name.toLowerCase()] = value
})

const ACCOUNT = { id: 'account-1', role: '' as UserRole }

async function call(context: Record<string, unknown>) {
  try {
    return { status: 200, result: await claimStatus({ context } as unknown as H3Event) }
  } catch (err) {
    if (!isError(err)) throw err
    return { status: err.statusCode, result: err.data as unknown }
  }
}

beforeEach(() => {
  account.loadAccountStatus.mockReset().mockResolvedValue(AccountStatus.PENDING)
  responseHeaders = {}
})

describe('GET /api/auth/native/claim-status', () => {
  it('says where the account stands, asked with its own token, and no cache keeps it', async () => {
    const { status, result } = await call({ user: ACCOUNT, accessToken: 'account-token' })

    expect(status).toBe(200)
    expect(result).toEqual({ account: AccountStatus.PENDING })
    expect(account.loadAccountStatus).toHaveBeenCalledWith(
      expect.anything(),
      ACCOUNT,
      'account-token',
    )
    expect(responseHeaders['cache-control']).toBe('no-store')
  })

  it('says null when the database cannot say yet', async () => {
    account.loadAccountStatus.mockResolvedValue(null)

    expect((await call({ user: ACCOUNT, accessToken: 'account-token' })).result).toEqual({
      account: null,
    })
  })

  it('answers 401 without a session, asking the database nothing', async () => {
    expect((await call({ user: null, accessToken: null })).status).toBe(401)
    expect((await call({ user: ACCOUNT, accessToken: null })).status).toBe(401)
    expect(account.loadAccountStatus).not.toHaveBeenCalled()
  })
})
