import type { H3Event } from 'h3'
import { describe, expect, it, vi } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { hasPermission } from '~/core/permissions'
import { UserRole } from '~/types/user'
import { revokeSession, toSession, toUser } from './auth-api'

// The seam between Supabase's shape and the app's. These assertions are what
// tells you the contract still holds — and the role cases are the ones whose
// failure is a security incident.

const WIRE_USER = {
  id: '7b0c4c1e-3a53-4a0b-9d6e-0d9d3c1a2b3c',
  email: 'residente@example.com',
  app_metadata: { role: 'residente', provider: 'email' },
  user_metadata: { name: 'Residente Civil', avatar_url: 'https://cdn.test/a.png' },
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-02-01T00:00:00.000Z',
}

describe('toUser', () => {
  it("maps the wire shape onto the app's User", () => {
    expect(toUser(WIRE_USER)).toEqual({
      id: '7b0c4c1e-3a53-4a0b-9d6e-0d9d3c1a2b3c',
      email: 'residente@example.com',
      name: 'Residente Civil',
      role: UserRole.RESIDENT,
      avatar: 'https://cdn.test/a.png',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-02-01T00:00:00.000Z',
    })
  })

  it('normalizes absent name and avatar to null', () => {
    const user = toUser({ ...WIRE_USER, user_metadata: {} })

    expect(user.name).toBeNull()
    expect(user.avatar).toBeNull()
  })

  it('never takes the role from metadata the user can edit', () => {
    // `user_metadata` is writable by the account's own owner. A role read from
    // there is a role anyone can give themselves from the browser console.
    const user = toUser({
      ...WIRE_USER,
      app_metadata: {},
      user_metadata: { role: 'admin' } as Record<string, string>,
    })

    expect(user.role).toBe('')
    expect(hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create')).toBe(false)
  })

  it('leaves a brand-new account, which has no role yet, with no access', () => {
    const user = toUser({ ...WIRE_USER, app_metadata: null })

    expect(hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create')).toBe(false)
  })

  it('keeps a role the app has never heard of, so the guard can refuse it', () => {
    // The mapping must not coerce an unknown role to a default: that would
    // silently grant whatever the default holds. Passing it through verbatim is
    // what makes deny-by-default work — ROLE_PERMISSIONS has no entry for it.
    const user = toUser({ ...WIRE_USER, app_metadata: { role: 'superuser' } })

    expect(user.role).toBe('superuser')
    expect(hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create')).toBe(false)
  })
})

describe('toSession', () => {
  it('keeps the token pair and nothing else', () => {
    // Whatever else Supabase sends alongside the tokens stays out of the
    // cookies — and out of the payload the browser receives.
    const session = toSession({
      access_token: 'access-abc',
      refresh_token: 'refresh-xyz',
      expires_in: 3600,
    })

    expect(session).toEqual({ accessToken: 'access-abc', refreshToken: 'refresh-xyz' })
  })
})

describe('revokeSession', () => {
  it("revokes only the given session, with that session's own token", async () => {
    const fetcher = vi.fn(async () => undefined)
    vi.stubGlobal('$fetch', fetcher)

    await revokeSession({} as H3Event, 'access-abc')

    expect(fetcher).toHaveBeenCalledWith(
      '/auth/v1/logout',
      expect.objectContaining({
        method: 'POST',
        query: { scope: 'local' },
        headers: expect.objectContaining({ Authorization: 'Bearer access-abc' }),
      }),
    )
  })
})
