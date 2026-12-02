import type { H3Event } from 'h3'
import { FetchError } from 'ofetch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountStatus } from '~/features/people/types'
import { UserRole } from '~/types/user'
import type { User } from '~/types/user'
import { loadAccountStatus, withAccountRole } from '~~/server/utils/account-repository'

// What the database knows about an account that the token does not say: its approved role and where its claim
// stands. The transport is the real one over a stand-in `$fetch`; what is asserted is whose token is sent, what is
// asked and how often, and that an outage is never read as «no role».

vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const fetcher = vi.fn()

function user(role: string): User {
  return {
    id: 'u1',
    email: '',
    name: null,
    role: role as UserRole,
    created_at: '2026-12-03T10:00:00.000Z',
    updated_at: '2026-12-03T10:00:00.000Z',
  }
}

function event(): H3Event {
  return { context: {} } as H3Event
}

function failure(status: number, data: unknown): FetchError {
  const error = new FetchError(`[POST] "https://supabase.test/rest/v1/rpc/x": ${status} Error`)
  error.response = { status } as Response
  error.data = data
  return error
}

beforeEach(() => {
  fetcher.mockReset()
  vi.stubGlobal('$fetch', fetcher)
})

describe('withAccountRole', () => {
  it('keeps a role the token carries and asks the database nothing', async () => {
    const resident = user(UserRole.RESIDENT)

    expect(await withAccountRole(event(), resident, 'token')).toBe(resident)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it("fills the role from my_role() with the account's own token when the token has none", async () => {
    fetcher.mockResolvedValue('almacenista')

    const filled = await withAccountRole(event(), user(''), 'token-of-the-account')

    expect(filled.role).toBe(UserRole.STOREKEEPER)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/my_role',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer token-of-the-account' }),
      }),
    )
  })

  it('asks once per request, however many times it is asked', async () => {
    fetcher.mockResolvedValue('sst')
    const request = event()

    await withAccountRole(request, user(''), 'token')
    const second = await withAccountRole(request, user(''), 'token')

    expect(second.role).toBe(UserRole.SAFETY_OFFICER)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('leaves an account the database gives no role with none', async () => {
    fetcher.mockResolvedValue('')

    expect((await withAccountRole(event(), user(''), 'token')).role).toBe('')
  })

  it('keeps a role the app has never heard of verbatim, so the guard refuses it', async () => {
    fetcher.mockResolvedValue('superuser')

    expect((await withAccountRole(event(), user(''), 'token')).role).toBe('superuser')
  })

  it('treats a database without the function yet as an account with no role', async () => {
    fetcher.mockRejectedValue(
      failure(404, { code: 'PGRST202', message: 'Could not find the function' }),
    )

    expect((await withAccountRole(event(), user(''), 'token')).role).toBe('')
  })

  it('never reads an outage as «no role»: it fails as a connection problem', async () => {
    fetcher.mockRejectedValue(failure(500, { message: 'down' }))

    await expect(withAccountRole(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })
  })

  it('refuses an answer that is not a role', async () => {
    fetcher.mockResolvedValue({ role: 'admin' })

    await expect(withAccountRole(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })
  })
})

describe('loadAccountStatus', () => {
  it.each(Object.values(UserRole))(
    'says «activa» for %s without asking: it holds a role of the app',
    async (role) => {
      expect(await loadAccountStatus(event(), user(role), 'token')).toBe(AccountStatus.ACTIVE)
      expect(fetcher).not.toHaveBeenCalled()
    },
  )

  it.each(Object.values(AccountStatus))('maps what the database says: %s', async (status) => {
    fetcher.mockResolvedValue(status)

    expect(await loadAccountStatus(event(), user(''), 'token')).toBe(status)
    expect(fetcher).toHaveBeenCalledWith(
      '/rest/v1/rpc/my_account_status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer token' }),
      }),
    )
  })

  it('asks the database for a role it does not know, which holds nothing', async () => {
    fetcher.mockResolvedValue('sin_reclamar')

    expect(await loadAccountStatus(event(), user('superuser'), 'token')).toBe(
      AccountStatus.UNCLAIMED,
    )
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('says nothing when the database has no such function yet', async () => {
    fetcher.mockRejectedValue(
      failure(404, { code: 'PGRST202', message: 'Could not find the function' }),
    )

    expect(await loadAccountStatus(event(), user(''), 'token')).toBeNull()
  })

  it('asks once per request', async () => {
    fetcher.mockResolvedValue('pendiente')
    const request = event()

    await loadAccountStatus(request, user(''), 'token')
    await loadAccountStatus(request, user(''), 'token')

    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('fails as a connection problem on an outage or a status it does not know', async () => {
    fetcher.mockRejectedValueOnce(failure(500, { message: 'down' }))
    await expect(loadAccountStatus(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })

    fetcher.mockResolvedValueOnce('otra_cosa')
    await expect(loadAccountStatus(event(), user(''), 'token')).rejects.toMatchObject({
      statusCode: 503,
    })
  })
})
