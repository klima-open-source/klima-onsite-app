import type { Permission } from '~/config/permissions'
import type { User } from '~/types/user'
import { describe, expect, it } from 'vitest'
import { ROLE_PERMISSIONS } from '~/config/permissions'
import { hasPermission } from '~/core/permissions'
import { UserRole } from '~/types/user'
import { isPublicRoute, loginUrl, pageAccess } from './access'
import { decodeRedirect } from './redirect'

// The page half of authorization. Both the route middleware and — through it —
// the server render ask this, so what it allows is what the app shows.

function userWith(role: string): User {
  return {
    id: '1',
    name: 'Test',
    email: 'test@example.com',
    role: role as UserRole,
    avatar: null,
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: '2024-01-01T00:00:00.000Z',
  }
}

describe('pageAccess', () => {
  it('lets anyone through a public route, signed in or not', () => {
    expect(pageAccess(null, '/login')).toBe('public')
    expect(pageAccess(userWith(UserRole.RESIDENT), '/logout')).toBe('public')
    expect(pageAccess(null, '/authorize')).toBe('public')
  })

  it('leaves the scheduled jobs to check their own secret: no session can reach them', () => {
    expect(pageAccess(null, '/cron/reminders')).toBe('public')
    expect(pageAccess(null, '/cronograma')).toBe('unauthenticated')
  })

  it('keeps the doors of a device account closed, though they sit under /api/auth, and the way to get one open', () => {
    // Entering and changing a PIN are done by a device account with its own session, which is resolved for them (the
    // database counts every failure against that device); the rest of /api/auth stays the way in.
    for (const path of [
      '/api/auth/native/pin',
      '/api/auth/native/activate',
      '/api/auth/native/cedula-login',
    ]) {
      expect(isPublicRoute(path)).toBe(false)
      expect(pageAccess(null, path)).toBe('unauthenticated')
    }
    for (const path of [
      '/api/auth/native/login',
      '/api/auth/native/refresh',
      '/api/auth/native/logout',
      '/api/auth/native/device',
      '/api/auth/native/pins',
      '/api/auth/login',
    ]) {
      expect(isPublicRoute(path)).toBe(true)
    }
  })

  it('sends a visitor without a session to sign in', () => {
    expect(pageAccess(null, '/')).toBe('unauthenticated')
    expect(pageAccess(undefined, '/reports')).toBe('unauthenticated')
  })

  it('allows a role that holds the permission', () => {
    expect(pageAccess(userWith(UserRole.ADMIN), '/')).toBe('allowed')
    expect(pageAccess(userWith(UserRole.RESIDENT), '/')).toBe('allowed')
  })

  it('keeps each role out of the screens that are not for it', () => {
    expect(pageAccess(userWith(UserRole.RESIDENT), '/tablero')).toBe('forbidden')
    expect(pageAccess(userWith(UserRole.COORDINATOR), '/tablero')).toBe('allowed')
    expect(pageAccess(userWith(UserRole.RESIDENT), '/ranking')).toBe('allowed')
  })

  it('refuses a signed-in role that lacks it', () => {
    // A role the backend invented and this app has never granted anything to.
    expect(pageAccess(userWith('viewer'), '/')).toBe('forbidden')
  })

  it('refuses a page nobody declared, whatever the role', () => {
    // Deny by omission: a new page fails loudly on the first click instead of
    // shipping open.
    expect(pageAccess(userWith(UserRole.ADMIN), '/reports')).toBe('undeclared')
  })
})

describe('loginUrl', () => {
  it('carries no redirect when there is nothing worth coming back to', () => {
    expect(loginUrl('/')).toBe('/login')
  })

  it('round-trips the route the visitor was headed to', () => {
    const url = new URL(loginUrl('/reports/2024', '?page=2'), 'http://localhost')

    expect(url.pathname).toBe('/login')
    expect(decodeRedirect(url.searchParams.get('redirect'))).toBe('/reports/2024?page=2')
  })

})

describe('«Personas»', () => {
  it('opens «Personas» to the office and the resident, and to nobody else', () => {
    const allowed = [UserRole.ADMIN, UserRole.RESIDENT]
    for (const role of Object.values(UserRole)) {
      const expected = allowed.includes(role) ? 'allowed' : 'forbidden'
      expect(pageAccess(userWith(role), '/personas')).toBe(expected)
    }
  })

  it('denies «Personas» to a role-less session and to one the app does not know', () => {
    expect(pageAccess(userWith(''), '/personas')).toBe('forbidden')
    expect(pageAccess(userWith('invitado'), '/personas')).toBe('forbidden')
    expect(pageAccess(null, '/personas')).toBe('unauthenticated')
  })

  it('gives the actions on people by role: the resident registers, restores and retires; only the office moves and reinstates', () => {
    const holders = (permission: Permission) =>
      Object.values(UserRole).filter((role) => hasPermission(ROLE_PERMISSIONS, role, permission))
    expect(holders('people:register')).toEqual([UserRole.ADMIN, UserRole.RESIDENT])
    expect(holders('people:reset')).toEqual([UserRole.ADMIN, UserRole.RESIDENT])
    expect(holders('people:retire')).toEqual([UserRole.ADMIN, UserRole.RESIDENT])
    expect(holders('people:move')).toEqual([UserRole.ADMIN])
    expect(holders('people:link')).toEqual([UserRole.ADMIN])
    expect(holders('people:erase')).toEqual([UserRole.ADMIN])
    expect(holders('people:reinstate')).toEqual([UserRole.ADMIN])
    expect(holders('people:settings')).toEqual([UserRole.ADMIN])
  })
})
