import type { H3Event } from 'h3'
import type { User } from '~/types/user'
import { isError } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '~/core/errors'
import { UserRole } from '~/types/user'
import handler from './auth'

// The middleware is the only thing standing between an anonymous request and
// the app's data, so what it does on a missing, rejected or unverifiable
// session is asserted here rather than discovered in production.

const { fetchMe, refreshSession } = vi.hoisted(() => ({
  fetchMe: vi.fn(),
  refreshSession: vi.fn(),
}))
vi.mock('~~/server/utils/auth-api', async (importActual) => ({
  ...(await importActual<typeof import('~~/server/utils/auth-api')>()),
  fetchMe,
  refreshSession,
}))

// What the database adds when a token carries no role: the repository's own test covers it, here it is a stand-in.
const { withAccountRole } = vi.hoisted(() => ({ withAccountRole: vi.fn() }))
vi.mock('~~/server/utils/account-repository', () => ({ withAccountRole }))

const { getAuthSession, clearAuthSession, setAuthSession, getBearerToken } = vi.hoisted(() => ({
  getAuthSession: vi.fn(),
  clearAuthSession: vi.fn(),
  setAuthSession: vi.fn(),
  getBearerToken: vi.fn<(event: H3Event) => string | null>(),
}))
vi.mock('~~/server/utils/session', () => ({
  getAuthSession,
  clearAuthSession,
  setAuthSession,
  getBearerToken,
}))

// Silenced on purpose: the outage case logs, and its own behaviour is covered
// by app/core/logger.test.ts.
vi.mock('~/core/logger', () => ({ logger: { error: vi.fn(() => 'logged') } }))

const SESSION = { accessToken: 'access-abc', refreshToken: 'refresh-xyz' }

let requestUrl = new URL('http://localhost/')
vi.stubGlobal('getRequestURL', () => requestUrl)
vi.stubGlobal('sendRedirect', (_event: unknown, location: string) => ({
  kind: 'redirect',
  location,
}))

function userWith(role: string): User {
  return {
    id: '1',
    email: 'test@example.com',
    name: 'Test',
    role: role as UserRole,
    avatar: null,
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: '2024-01-01T00:00:00.000Z',
  }
}

type Outcome =
  { kind: 'resolved' } | { kind: 'redirect'; location: string } | { kind: 'error'; status: number }

async function callAuth(pathname: string, session: typeof SESSION | null = null) {
  requestUrl = new URL(`http://localhost${pathname}`)
  getAuthSession.mockReturnValue(session)

  const event = { context: {} } as H3Event

  let outcome: Outcome
  try {
    outcome = ((await handler(event)) as Outcome | undefined) ?? { kind: 'resolved' }
  } catch (err) {
    if (!isError(err)) throw err
    outcome = { kind: 'error', status: err.statusCode }
  }

  return { outcome, context: event.context, cleared: clearAuthSession.mock.calls.length > 0 }
}

beforeEach(() => {
  fetchMe.mockReset()
  refreshSession.mockReset()
  clearAuthSession.mockClear()
  setAuthSession.mockClear()
  getBearerToken.mockReset().mockReturnValue(null)
  withAccountRole.mockReset().mockImplementation(async (_event, user) => user)
})

describe('auth middleware', () => {
  it('lets a public route through without a session', async () => {
    const { outcome } = await callAuth('/login')

    expect(outcome).toEqual({ kind: 'resolved' })
    expect(fetchMe).not.toHaveBeenCalled()
  })

  it('leaves build assets and public files alone', async () => {
    // Asking /auth/me about a stylesheet would put a backend call in front of
    // every file the page loads.
    expect((await callAuth('/_nuxt/entry.js')).outcome).toEqual({ kind: 'resolved' })
    expect((await callAuth('/favicon.ico')).outcome).toEqual({ kind: 'resolved' })
    expect(fetchMe).not.toHaveBeenCalled()
  })

  it('sends a page request without a session to the login page', async () => {
    const { outcome } = await callAuth('/')

    expect(outcome).toEqual({ kind: 'redirect', location: '/login' })
  })

  it('keeps the route it was headed to in the redirect', async () => {
    const { outcome } = await callAuth('/reports')

    expect(outcome).toMatchObject({ kind: 'redirect' })
    expect((outcome as { location: string }).location).toMatch(/^\/login\?redirect=/)
  })

  it('answers an endpoint request without a session with 401 instead of redirecting', async () => {
    // A fetch() follows a 302 in silence and then fails parsing login HTML.
    const { outcome } = await callAuth('/api/reports')

    expect(outcome).toEqual({ kind: 'error', status: 401 })
  })

  it('resolves the user and exposes the access token on a valid session', async () => {
    fetchMe.mockResolvedValue(userWith(UserRole.ADMIN))

    const { outcome, context } = await callAuth('/', SESSION)

    expect(outcome).toEqual({ kind: 'resolved' })
    expect(context.user?.role).toBe(UserRole.ADMIN)
    expect(context.accessToken).toBe(SESSION.accessToken)
  })

  it('installs a guard bound to the resolved user', async () => {
    fetchMe.mockResolvedValue(userWith(UserRole.RESIDENT))
    const granted = await callAuth('/', SESSION)
    expect(() => granted.context.requirePermission('projects:read')).not.toThrow()

    // Same request, a role this app grants nothing to: the guard follows the
    // user it was bound to, not the route.
    fetchMe.mockResolvedValue(userWith('viewer'))
    const refused = await callAuth('/', SESSION)
    expect(() => refused.context.requirePermission('projects:read')).toThrow()
  })

  it('renews an expired access token instead of asking the user to sign in again', async () => {
    // The everyday case in the field: the phone was offline for hours, the
    // hour-long access token ran out, and the resident is back with reports.
    const renewed = { accessToken: 'access-new', refreshToken: 'refresh-new' }
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'Token expired.'))
    refreshSession.mockResolvedValue({ user: userWith(UserRole.RESIDENT), session: renewed })

    const { outcome, context, cleared } = await callAuth('/api/reports', SESSION)

    expect(outcome).toEqual({ kind: 'resolved' })
    expect(refreshSession.mock.calls[0]?.[1]).toBe(SESSION.refreshToken)
    expect(setAuthSession.mock.calls[0]?.[1]).toEqual(renewed)
    expect(context.user?.role).toBe(UserRole.RESIDENT)
    // The rest of the request must use the token that works, not the dead one.
    expect(context.accessToken).toBe('access-new')
    expect(cleared).toBe(false)
  })

  it('ends the session when the refresh token is no good either', async () => {
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'Token expired.'))
    // Supabase answers an unusable refresh token with a 400, not a 401.
    refreshSession.mockRejectedValue(new AppError('BAD_REQUEST', 'Invalid Refresh Token'))

    const { outcome, cleared } = await callAuth('/', SESSION)

    expect(outcome).toEqual({ kind: 'redirect', location: '/login' })
    expect(cleared).toBe(true)
  })

  it('answers 401 to an endpoint without erasing cookies another request may have just renewed', async () => {
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'Token expired.'))
    refreshSession.mockRejectedValue(new AppError('BAD_REQUEST', 'Invalid Refresh Token'))

    const { outcome, cleared } = await callAuth('/api/reports', SESSION)

    expect(outcome).toEqual({ kind: 'error', status: 401 })
    expect(cleared).toBe(false)
  })

  it('keeps the session when the renewal fails only because the backend is down', async () => {
    // Signing a resident out here would strand their queued reports behind a
    // login they cannot complete without signal.
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'Token expired.'))
    refreshSession.mockRejectedValue(new AppError('NETWORK', 'Connection refused.'))

    const { outcome, cleared } = await callAuth('/api/reports', SESSION)

    expect(outcome).toEqual({ kind: 'error', status: 503 })
    expect(cleared).toBe(false)
  })

  it('fails the request but keeps the session when the backend is unreachable', async () => {
    // An outage must not sign everyone out: that turns downtime into a stampede
    // of logins and throws away whatever the user was doing.
    fetchMe.mockRejectedValue(new AppError('NETWORK', 'Connection refused.'))

    const { outcome, cleared } = await callAuth('/', SESSION)

    expect(outcome).toEqual({ kind: 'error', status: 503 })
    expect(cleared).toBe(false)
  })

  it('keeps the session when the backend answers 500', async () => {
    fetchMe.mockRejectedValue(new AppError('SERVER_ERROR', 'Boom.'))

    const { outcome, cleared } = await callAuth('/', SESSION)

    expect(outcome).toEqual({ kind: 'error', status: 503 })
    expect(cleared).toBe(false)
  })
})

describe('auth middleware on endpoints', () => {
  it('does not apply the page table to /api', async () => {
    // /api/reports is absent from AUTH_ROUTE_PERMISSIONS by design: the handler
    // authorizes itself, per method.
    fetchMe.mockResolvedValue(userWith(UserRole.ADMIN))

    const { outcome } = await callAuth('/api/reports', SESSION)

    expect(outcome).toEqual({ kind: 'resolved' })
  })

  it('leaves the decision to the handler, which gets a guard bound to the user', async () => {
    fetchMe.mockResolvedValue(userWith('viewer'))

    const { outcome, context } = await callAuth('/api/reports', SESSION)

    // The middleware passes it through...
    expect(outcome).toEqual({ kind: 'resolved' })
    // ...and the handler's own call is what refuses.
    expect(() => context.requirePermission('projects:read')).toThrow()
  })
})

// The native app keeps no cookies and sends `Authorization: Bearer`. It is
// honoured only on an endpoint and only when no cookie session exists, and it
// is never refreshed here: the app renews its own pair through /api/auth/native.
describe('auth middleware with a bearer token', () => {
  const BEARER = 'bearer-token-1'

  it('a request with session cookies ignores the bearer header', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockResolvedValue(userWith(UserRole.RESIDENT))

    const { outcome, context } = await callAuth('/api/reports', SESSION)

    expect(outcome).toEqual({ kind: 'resolved' })
    expect(fetchMe.mock.calls.map((call) => call[1])).toEqual([SESSION.accessToken])
    expect(context.accessToken).toBe(SESSION.accessToken)
  })

  it('a bearer request to /api resolves the user from the token', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockResolvedValue(userWith(UserRole.RESIDENT))

    const { outcome, context, cleared } = await callAuth('/api/reports')

    expect(outcome).toEqual({ kind: 'resolved' })
    expect(fetchMe.mock.calls[0]?.[1]).toBe(BEARER)
    expect(context.user?.role).toBe(UserRole.RESIDENT)
    expect(context.accessToken).toBe(BEARER)
    expect(() => context.requirePermission('projects:read')).not.toThrow()
    expect(cleared).toBe(false)
  })

  it('a rejected bearer token answers 401 without refreshing or setting cookies', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'Token expired.'))

    const { outcome, cleared } = await callAuth('/api/reports')

    expect(outcome).toEqual({ kind: 'error', status: 401 })
    expect(refreshSession).not.toHaveBeenCalled()
    expect(setAuthSession).not.toHaveBeenCalled()
    expect(cleared).toBe(false)
  })

  it('a bearer request while Supabase is down answers 503', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockRejectedValue(new AppError('NETWORK', 'Connection refused.'))

    const { outcome, cleared } = await callAuth('/api/reports')

    expect(outcome).toEqual({ kind: 'error', status: 503 })
    expect(refreshSession).not.toHaveBeenCalled()
    expect(cleared).toBe(false)
  })

  it('a bearer token is never accepted for a page request', async () => {
    getBearerToken.mockReturnValue(BEARER)

    const { outcome } = await callAuth('/tablero')

    expect(outcome).toMatchObject({ kind: 'redirect' })
    expect((outcome as { location: string }).location).toMatch(/^\/login\?redirect=/)
    expect(fetchMe).not.toHaveBeenCalled()
  })

  it('a malformed Authorization header is treated as no session', async () => {
    // The real parser, not the mock: what `getBearerToken` accepts is decided
    // there, and this proves the middleware ends the request when it says null.
    const { getBearerToken: real } =
      await vi.importActual<typeof import('~~/server/utils/session')>('~~/server/utils/session')
    vi.stubGlobal('getRequestHeader', () => 'Bearer not valid;')
    getBearerToken.mockImplementation(real)

    const { outcome } = await callAuth('/api/reports')

    expect(outcome).toEqual({ kind: 'error', status: 401 })
    expect(fetchMe).not.toHaveBeenCalled()
  })

  it('a stale cookie pair with a valid bearer answers 401 and never consults the bearer', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'Token expired.'))
    refreshSession.mockRejectedValue(new AppError('BAD_REQUEST', 'Invalid Refresh Token'))

    const { outcome, cleared } = await callAuth('/api/reports', SESSION)

    expect(outcome).toEqual({ kind: 'error', status: 401 })
    expect(fetchMe.mock.calls.map((call) => call[1])).toEqual([SESSION.accessToken])
    expect(getBearerToken).not.toHaveBeenCalled()
    expect(cleared).toBe(false)
  })
})

describe('auth middleware and the role the database gives', () => {
  const BEARER = 'bearer-token-1'
  const approved = { ...userWith(''), role: UserRole.STOREKEEPER }

  it('a bearer account with no role in its token gets the one the database gives, asked with its own token', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockResolvedValue(userWith(''))
    withAccountRole.mockResolvedValue(approved)

    const { outcome, context } = await callAuth('/api/projects')

    expect(outcome).toEqual({ kind: 'resolved' })
    expect(withAccountRole.mock.calls[0]?.[2]).toBe(BEARER)
    expect(context.user?.role).toBe(UserRole.STOREKEEPER)
    expect(() => context.requirePermission('reports:create')).not.toThrow()
    expect(() => context.requirePermission('people:register')).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    )
  })

  it('an account the database gives no role stays denied: 403, not a session of someone', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockResolvedValue(userWith(''))

    const { context } = await callAuth('/api/projects')

    expect(() => context.requirePermission('projects:read')).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    )
  })

  it('a cookie session gets it too', async () => {
    fetchMe.mockResolvedValue(userWith(''))
    withAccountRole.mockResolvedValue(approved)

    const { context } = await callAuth('/api/projects', SESSION)

    expect(withAccountRole.mock.calls[0]?.[2]).toBe(SESSION.accessToken)
    expect(context.user?.role).toBe(UserRole.STOREKEEPER)
  })

  it('a renewed session gets it too', async () => {
    fetchMe.mockRejectedValue(new AppError('UNAUTHORIZED', 'jwt expired'))
    refreshSession.mockResolvedValue({
      user: userWith(''),
      session: { accessToken: 'access-new', refreshToken: 'refresh-new' },
    })
    withAccountRole.mockResolvedValue(approved)

    const { context } = await callAuth('/api/projects', SESSION)

    expect(withAccountRole.mock.calls[0]?.[2]).toBe('access-new')
    expect(context.user?.role).toBe(UserRole.STOREKEEPER)
  })

  it('a database that cannot answer fails the request as an outage and signs nobody out', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockResolvedValue(userWith(''))
    withAccountRole.mockRejectedValue(new AppError('NETWORK', 'down'))

    const { outcome, cleared } = await callAuth('/api/projects')

    expect(outcome).toEqual({ kind: 'error', status: 503 })
    expect(cleared).toBe(false)
  })

  it('the doors of a device account are resolved from its bearer token, though they sit under /api/auth', async () => {
    getBearerToken.mockReturnValue(BEARER)
    fetchMe.mockResolvedValue(userWith(''))

    for (const path of ['/api/auth/native/pin', '/api/auth/native/activate', '/api/auth/native/cedula-login']) {
      const { outcome, context } = await callAuth(path)

      expect(outcome).toEqual({ kind: 'resolved' })
      expect(context.user?.id).toBe('1')
      expect(context.accessToken).toBe(BEARER)
    }
  })

  it('the doors of a device account without a session answer 401', async () => {
    expect((await callAuth('/api/auth/native/activate')).outcome).toEqual({ kind: 'error', status: 401 })
  })

  it('the way to get a device account stays open: login, refresh and device need no session and ask nobody', async () => {
    getBearerToken.mockReturnValue(BEARER)

    for (const path of ['/api/auth/native/login', '/api/auth/native/refresh', '/api/auth/native/device']) {
      expect((await callAuth(path)).outcome).toEqual({ kind: 'resolved' })
    }
    expect(fetchMe).not.toHaveBeenCalled()
  })
})
