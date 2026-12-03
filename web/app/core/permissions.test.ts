import type { Permission } from '~/config/permissions'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NAVIGATION_ITEMS } from '~/config/navigation'
import { AUTH_ROUTE_PERMISSIONS, ROLE_PERMISSIONS } from '~/config/permissions'
import { UserRole } from '~/types/user'
import { hasPermission, permissionForRoute } from './permissions'

// This is the access control of the app: the role × permission matrix is
// asserted in full, and the unknown role and the undeclared page are the cases
// that must fail shut. Enforcement itself is server/utils/guard.test.ts and
// server/middleware/auth.test.ts.

describe('hasPermission', () => {
  const matrix: Array<[UserRole, Permission, boolean]> = [
    [UserRole.ADMIN, 'projects:read', true],
    [UserRole.ADMIN, 'reports:create', true],
    [UserRole.ADMIN, 'board:read', true],
    [UserRole.COORDINATOR, 'projects:read', true],
    // Coordinators follow the work; the record of what happened on site is
    // written only by the people who were there.
    [UserRole.COORDINATOR, 'reports:create', false],
    [UserRole.COORDINATOR, 'board:read', true],
    [UserRole.RESIDENT, 'projects:read', true],
    [UserRole.RESIDENT, 'reports:create', true],
    [UserRole.RESIDENT, 'board:read', false],
    // The ranking is public by design: everyone in it can see it.
    [UserRole.ADMIN, 'ranking:read', true],
    [UserRole.COORDINATOR, 'ranking:read', true],
    [UserRole.RESIDENT, 'ranking:read', true],
    // Only an admin adds projects; the database refuses anyone else as well.
    [UserRole.ADMIN, 'projects:manage', true],
    [UserRole.COORDINATOR, 'projects:manage', false],
    [UserRole.RESIDENT, 'projects:manage', false],
    // The office sends notices; the field receives them and confirms.
    [UserRole.ADMIN, 'notices:send', true],
    [UserRole.COORDINATOR, 'notices:send', true],
    [UserRole.RESIDENT, 'notices:send', false],
    [UserRole.ADMIN, 'notices:read', true],
    [UserRole.COORDINATOR, 'notices:read', true],
    [UserRole.RESIDENT, 'notices:read', true],
    // Everyone's use of the app is recorded; only the office reads it.
    [UserRole.ADMIN, 'usage:write', true],
    [UserRole.COORDINATOR, 'usage:write', true],
    [UserRole.RESIDENT, 'usage:write', true],
    [UserRole.ADMIN, 'usage:read', true],
    [UserRole.COORDINATOR, 'usage:read', true],
    [UserRole.RESIDENT, 'usage:read', false],
    // A regional leader follows her region and may carry a project of her own.
    [UserRole.REGIONAL_LEADER, 'projects:read', true],
    [UserRole.REGIONAL_LEADER, 'reports:create', true],
    [UserRole.REGIONAL_LEADER, 'board:read', true],
    [UserRole.REGIONAL_LEADER, 'notices:send', true],
    [UserRole.REGIONAL_LEADER, 'projects:manage', false],
    [UserRole.REGIONAL_LEADER, 'usage:read', false],
    // Quality reads what a coordinator reads, and writes no reports.
    [UserRole.QUALITY, 'board:read', true],
    [UserRole.QUALITY, 'notices:send', true],
    [UserRole.QUALITY, 'usage:read', true],
    [UserRole.QUALITY, 'reports:create', false],
    [UserRole.QUALITY, 'projects:manage', false],
    // Who works where is decided by an admin and by nobody else.
    [UserRole.ADMIN, 'assignments:manage', true],
    [UserRole.COORDINATOR, 'assignments:manage', false],
    [UserRole.QUALITY, 'assignments:manage', false],
    [UserRole.REGIONAL_LEADER, 'assignments:manage', false],
    [UserRole.RESIDENT, 'assignments:manage', false],
    // The SST and the storekeeper report on their project and read nothing of the office's.
    [UserRole.SAFETY_OFFICER, 'reports:create', true],
    [UserRole.SAFETY_OFFICER, 'board:read', false],
    [UserRole.SAFETY_OFFICER, 'assignments:manage', false],
    [UserRole.STOREKEEPER, 'reports:create', true],
    [UserRole.STOREKEEPER, 'board:read', false],
    [UserRole.STOREKEEPER, 'usage:read', false],
  ]

  it.each(matrix)('%s %s the permission %s', (role, permission, expected) => {
    expect(hasPermission(ROLE_PERMISSIONS, role, permission)).toBe(expected)
  })

  it('grants nothing to a role the frontend has never heard of', () => {
    // A role added to the backend arrives with no grants, so a restrictive new
    // role cannot widen access here by falling back to a known one.
    expect(hasPermission(ROLE_PERMISSIONS, 'viewer', 'projects:read')).toBe(false)
    expect(hasPermission(ROLE_PERMISSIONS, 'viewer', 'assignments:manage')).toBe(false)
  })

  it('gives quality exactly what a coordinator holds', () => {
    expect([...ROLE_PERMISSIONS[UserRole.QUALITY]]).toEqual([
      ...ROLE_PERMISSIONS[UserRole.COORDINATOR],
    ])
  })

  it('grants nothing without a role', () => {
    expect(hasPermission(ROLE_PERMISSIONS, null, 'projects:read')).toBe(false)
    expect(hasPermission(ROLE_PERMISSIONS, undefined, 'projects:read')).toBe(false)
  })
})

describe('the O&M permissions', () => {
  // `presence:write` is every role's, the `people:` ones the approvers' and the `photos:` ones the obra's: each has its own block.
  const granted = (role: UserRole) =>
    [...ROLE_PERMISSIONS[role]]
      .filter(
        (permission) =>
          permission !== 'presence:write' &&
          !permission.startsWith('people:') &&
          !permission.startsWith('photos:') &&
          !permission.startsWith('inventory:'),
      )
      .toSorted()

  it('an O&M technician holds exactly terms:accept, visits:create, visitors:report and usage:write', () => {
    expect(granted(UserRole.OM_TECHNICIAN)).toEqual(['terms:accept', 'usage:write', 'visitors:report', 'visits:create'])
    // No projects, reports or board: the technician never sees a site report.
    expect(hasPermission(ROLE_PERMISSIONS, UserRole.OM_TECHNICIAN, 'projects:read')).toBe(false)
    expect(hasPermission(ROLE_PERMISSIONS, UserRole.OM_TECHNICIAN, 'reports:create')).toBe(false)
  })

  it('the office reads and audits visits but never creates them', () => {
    for (const role of [UserRole.ADMIN, UserRole.COORDINATOR, UserRole.QUALITY]) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visits:read')).toBe(true)
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visits:audit')).toBe(true)
      expect(hasPermission(ROLE_PERMISSIONS, role, 'terms:accept')).toBe(true)
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visits:create')).toBe(false)
    }
  })

  it('a resident gains only terms:accept and, for visitors, visitors:report', () => {
    expect(granted(UserRole.RESIDENT)).toEqual(
      [
        'projects:read',
        'reports:create',
        'ranking:read',
        'notices:read',
        'usage:write',
        'terms:accept',
        'visitors:report',
      ].toSorted(),
    )
    expect(granted(UserRole.REGIONAL_LEADER)).toEqual(
      [
        'projects:read',
        'reports:create',
        'board:read',
        'ranking:read',
        'notices:send',
        'notices:read',
        'usage:write',
        'terms:accept',
        'visitors:report',
      ].toSorted(),
    )
    for (const permission of ['visits:create', 'visits:read', 'visits:audit'] as const) {
      expect(hasPermission(ROLE_PERMISSIONS, UserRole.RESIDENT, permission)).toBe(false)
      expect(hasPermission(ROLE_PERMISSIONS, UserRole.REGIONAL_LEADER, permission)).toBe(false)
    }
  })

  it('an unknown role holds nothing', () => {
    for (const permission of ['terms:accept', 'visits:create', 'visits:read', 'visits:audit'] as const) {
      expect(hasPermission(ROLE_PERMISSIONS, 'jefe_de_algo', permission)).toBe(false)
    }
  })
})

describe('the visitors permissions', () => {
  const VISITOR_PERMISSIONS = ['visitors:report', 'visitors:read'] as const

  it('visitors:report is for whoever is at a farm: technician, resident, regional leader and an admin', () => {
    for (const role of [UserRole.OM_TECHNICIAN, UserRole.RESIDENT, UserRole.REGIONAL_LEADER, UserRole.ADMIN]) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visitors:report')).toBe(true)
    }
    // The office is not on the farm: it reads, it does not report.
    for (const role of [UserRole.COORDINATOR, UserRole.QUALITY]) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visitors:report')).toBe(false)
    }
  })

  it('visitors:read is the office alone: admin, coordinator and quality', () => {
    for (const role of [UserRole.ADMIN, UserRole.COORDINATOR, UserRole.QUALITY]) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visitors:read')).toBe(true)
    }
    // Neither a regional leader, nor a resident, nor a technician reads a visitor's name or plate.
    for (const role of [UserRole.REGIONAL_LEADER, UserRole.RESIDENT, UserRole.OM_TECHNICIAN]) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'visitors:read')).toBe(false)
    }
  })

  it('an unknown role, no role and a role that was never granted anything hold neither (deny by default)', () => {
    for (const permission of VISITOR_PERMISSIONS) {
      expect(hasPermission(ROLE_PERMISSIONS, 'jefe_de_algo', permission)).toBe(false)
      expect(hasPermission(ROLE_PERMISSIONS, 'invitado', permission)).toBe(false)
      expect(hasPermission(ROLE_PERMISSIONS, null, permission)).toBe(false)
      expect(hasPermission(ROLE_PERMISSIONS, undefined, permission)).toBe(false)
      expect(hasPermission(ROLE_PERMISSIONS, '', permission)).toBe(false)
    }
  })

  it('everything else every role could do before is exactly as it was', () => {
    const withoutVisitors = (role: UserRole) =>
      [...ROLE_PERMISSIONS[role]]
        .filter(
          (permission) =>
            !permission.startsWith('visitors:') &&
            !permission.startsWith('presence:') &&
            !permission.startsWith('photos:') &&
            !permission.startsWith('inventory:') &&
            !permission.startsWith('people:'),
        )
        .toSorted()
    const office = [
      'projects:read', 'board:read', 'ranking:read', 'notices:send', 'notices:read', 'usage:write', 'usage:read',
      'terms:accept', 'visits:read', 'visits:audit',
    ].toSorted()
    expect(withoutVisitors(UserRole.COORDINATOR)).toEqual(office)
    expect(withoutVisitors(UserRole.QUALITY)).toEqual(office)
    expect(withoutVisitors(UserRole.ADMIN)).toEqual(
      [
        'projects:read', 'projects:manage', 'reports:create', 'board:read', 'ranking:read', 'notices:send',
        'notices:read', 'usage:write', 'usage:read', 'assignments:manage', 'terms:accept', 'visits:read', 'visits:audit',
      ].toSorted(),
    )
    expect(withoutVisitors(UserRole.REGIONAL_LEADER)).toEqual(
      [
        'projects:read', 'reports:create', 'board:read', 'ranking:read', 'notices:send', 'notices:read',
        'usage:write', 'terms:accept',
      ].toSorted(),
    )
    expect(withoutVisitors(UserRole.RESIDENT)).toEqual(
      ['projects:read', 'reports:create', 'ranking:read', 'notices:read', 'usage:write', 'terms:accept'].toSorted(),
    )
    expect(withoutVisitors(UserRole.OM_TECHNICIAN)).toEqual(['terms:accept', 'usage:write', 'visits:create'])
  })
})

describe('the farm entry permission', () => {
  it('presence:write is every role of the app\'s: whoever enters a farm leaves a record of it', () => {
    for (const role of Object.values(UserRole)) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'presence:write')).toBe(true)
    }
  })

  it('an unknown role, no role and a role that was never granted anything do not hold it (deny by default)', () => {
    for (const role of ['jefe_de_algo', 'invitado', 'robot_recordatorios', '', null, undefined]) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'presence:write')).toBe(false)
    }
  })

  it('it is the one presence permission: nobody reads anyone\'s entries through the app', () => {
    for (const role of Object.values(UserRole)) {
      expect(ROLE_PERMISSIONS[role].filter((permission) => permission.startsWith('presence:'))).toEqual(['presence:write'])
    }
  })

  it('the database knows the same roles (has_app_role): one the app adds and the database does not would be refused there', () => {
    const migrations = new URL('../../supabase/migrations/', import.meta.url)
    // The definition in force: the last migration that writes the function.
    const sql =
      readdirSync(migrations)
        .filter((name) => name.endsWith('.sql'))
        .toSorted()
        .map((name) => readFileSync(new URL(name, migrations), 'utf8'))
        .findLast((text) => text.includes('function public.has_app_role()')) ?? ''
    const listed = /function public\.has_app_role\(\)[^]*?jwt_role\(\) in \(([^)]*)\)/.exec(sql)?.[1] ?? ''
    expect([...listed.matchAll(/'([^']+)'/g)].map((match) => match[1]).toSorted()).toEqual(
      Object.values(UserRole).toSorted(),
    )
  })
})

describe('the SST and the storekeeper', () => {
  // Their report and what every role of the app holds. Visitors (TV.1) and the material log (TV.4) come
  // with their own tasks: no permission before its consumer.
  const REPORTER = [
    'projects:read',
    'reports:create',
    'ranking:read',
    'notices:read',
    'usage:write',
    'terms:accept',
    'presence:write',
    // The photo of the day: both are asked for it, neither creates a point.
    'photos:read',
    'photos:capture',
  ].toSorted()

  it('the SST holds exactly what reporting on a project needs, and reads the stock of its obra', () => {
    expect([...ROLE_PERMISSIONS[UserRole.SAFETY_OFFICER]].toSorted()).toEqual([...REPORTER, 'inventory:read'].toSorted())
  })

  it('the storekeeper holds the same, and speaks the stock movements of her obra', () => {
    expect([...ROLE_PERMISSIONS[UserRole.STOREKEEPER]].toSorted()).toEqual(
      [...REPORTER, 'inventory:read', 'inventory:record'].toSorted(),
    )
  })

  it.each([UserRole.SAFETY_OFFICER, UserRole.STOREKEEPER])(
    '%s reads nothing of the office and reports no visitors yet',
    (role) => {
      for (const permission of [
        'board:read',
        'notices:send',
        'usage:read',
        'assignments:manage',
        'projects:manage',
        'visits:create',
        'visits:read',
        'visits:audit',
        'visitors:report',
        'visitors:read',
      ] as const) {
        expect(hasPermission(ROLE_PERMISSIONS, role, permission)).toBe(false)
      }
    },
  )

  it('the Operario and the vigilante are not roles of the app yet: they hold nothing', () => {
    for (const role of ['trabajador', 'vigilante']) {
      expect(hasPermission(ROLE_PERMISSIONS, role, 'reports:create')).toBe(false)
      expect(hasPermission(ROLE_PERMISSIONS, role, 'projects:read')).toBe(false)
    }
  })
})

describe("permissionForRoute (the app's own table)", () => {
  it('resolves each declared page to its permission', () => {
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/')).toBe('projects:read')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/tablero')).toBe('board:read')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/ranking')).toBe('ranking:read')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/cronograma')).toBe('board:read')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/avisos')).toBe('notices:send')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/oficina')).toBe('notices:read')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/uso')).toBe('usage:read')
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/asignaciones')).toBe('assignments:manage')
  })

  it('returns null for a page that is not declared', () => {
    // Null is the deny case: callers must not read it as "unrestricted".
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/reports')).toBeNull()
  })

  it('does not let the root entry act as a prefix for every path', () => {
    // As a plain string prefix, '/' would swallow every path and undo the
    // deny-by-default — every role holds 'projects:read'.
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/admin')).toBeNull()
    expect(permissionForRoute(AUTH_ROUTE_PERMISSIONS, '/anything/nested')).toBeNull()
  })
})

describe('permissionForRoute (prefix resolution)', () => {
  // Fixture tables: these pin the matching rules themselves, independent of
  // whatever pages this particular app happens to declare.
  const routes = { '/admin': 'users:read', '/admin/danger': 'users:delete' } as const

  it('applies a declared page to everything nested under it', () => {
    expect(permissionForRoute(routes, '/admin/settings')).toBe('users:read')
  })

  it('resolves with the longest matching prefix, not the first one', () => {
    expect(permissionForRoute(routes, '/admin/danger')).toBe('users:delete')
    expect(permissionForRoute(routes, '/admin/danger/nested')).toBe('users:delete')
    expect(permissionForRoute(routes, '/admin/other')).toBe('users:read')
  })

  it('does not match a sibling that merely shares a prefix string', () => {
    expect(permissionForRoute(routes, '/admin-panel')).toBeNull()
  })
})

describe('the sidebar never offers a link the guard would refuse', () => {
  // Nav visibility and route access are declared separately on purpose — you
  // may want a screen reachable but unlisted. The reverse is always a bug: a
  // menu entry that 403s on click. This is the only direction worth pinning.
  it.each(Object.values(UserRole))('holds for %s', (role) => {
    // A role that sees no entry at all (the O&M technician) holds trivially.
    expect(NAVIGATION_ITEMS.length).toBeGreaterThan(0)
    for (const item of NAVIGATION_ITEMS) {
      if (!hasPermission(ROLE_PERMISSIONS, role, item.requiredPermission)) continue

      const required = permissionForRoute(AUTH_ROUTE_PERMISSIONS, item.to)
      expect(required, `${item.to} is in the menu but not in AUTH_ROUTE_PERMISSIONS`).not.toBeNull()
      expect(
        hasPermission(ROLE_PERMISSIONS, role, required!),
        `${role} sees "${item.title}" but would be refused at ${item.to}`,
      ).toBe(true)
    }
  })
})

describe('the people permissions', () => {
  const PEOPLE_PERMISSIONS = [
    'people:register',
    'people:reset',
    'people:retire',
    'people:reinstate',
    'people:move',
    'people:link',
    'people:erase',
    'people:settings',
  ] as const satisfies readonly Permission[]
  const held = (role: string) =>
    PEOPLE_PERMISSIONS.filter((permission) => hasPermission(ROLE_PERMISSIONS, role, permission))

  it('the office holds all of them: registering, resetting, retiring, reinstating, moving and the switch', () => {
    expect(held(UserRole.ADMIN)).toEqual([...PEOPLE_PERMISSIONS])
  })

  it('a resident registers, resets and retires, and never reinstates, moves or opens the way in', () => {
    expect(held(UserRole.RESIDENT)).toEqual(['people:register', 'people:reset', 'people:retire'])
  })

  it('nobody else holds any of them, a regional leader included', () => {
    for (const role of [
      UserRole.COORDINATOR,
      UserRole.QUALITY,
      UserRole.REGIONAL_LEADER,
      UserRole.OM_TECHNICIAN,
      UserRole.SAFETY_OFFICER,
      UserRole.STOREKEEPER,
    ]) {
      expect(held(role)).toEqual([])
    }
  })

  it('an account with no role, a null one and an unknown one hold none', () => {
    for (const role of ['', null, undefined, 'jefe_de_algo']) {
      expect(held(role as string)).toEqual([])
    }
  })
})

describe('the photo of the day permissions', () => {
  const matrix: Array<[UserRole, Permission, boolean]> = [
    // The three reporting roles are asked for the photo; nobody else is.
    [UserRole.RESIDENT, 'photos:capture', true],
    [UserRole.SAFETY_OFFICER, 'photos:capture', true],
    [UserRole.STOREKEEPER, 'photos:capture', true],
    [UserRole.ADMIN, 'photos:capture', false],
    [UserRole.COORDINATOR, 'photos:capture', false],
    [UserRole.QUALITY, 'photos:capture', false],
    [UserRole.REGIONAL_LEADER, 'photos:capture', false],
    [UserRole.OM_TECHNICIAN, 'photos:capture', false],
    // A point is created by the obra's resident (and an admin); a storekeeper and an SST cannot.
    [UserRole.RESIDENT, 'photos:create', true],
    [UserRole.ADMIN, 'photos:create', true],
    [UserRole.STOREKEEPER, 'photos:create', false],
    [UserRole.SAFETY_OFFICER, 'photos:create', false],
    [UserRole.COORDINATOR, 'photos:create', false],
    // Renaming and retiring: the admin alone.
    [UserRole.ADMIN, 'photos:manage', true],
    [UserRole.RESIDENT, 'photos:manage', false],
    [UserRole.COORDINATOR, 'photos:manage', false],
    // The fotograma: the office and the resident.
    [UserRole.ADMIN, 'photos:watch', true],
    [UserRole.COORDINATOR, 'photos:watch', true],
    [UserRole.QUALITY, 'photos:watch', true],
    [UserRole.RESIDENT, 'photos:watch', true],
    [UserRole.STOREKEEPER, 'photos:watch', false],
    [UserRole.SAFETY_OFFICER, 'photos:watch', false],
    [UserRole.OM_TECHNICIAN, 'photos:watch', false],
    // Reading a point and its reference: whoever sees an obra, never an O&M technician.
    [UserRole.STOREKEEPER, 'photos:read', true],
    [UserRole.COORDINATOR, 'photos:read', true],
    [UserRole.OM_TECHNICIAN, 'photos:read', false],
    [UserRole.REGIONAL_LEADER, 'photos:read', false],
  ]

  it.each(matrix)('%s %s the permission %s', (role, permission, expected) => {
    expect(hasPermission(ROLE_PERMISSIONS, role, permission)).toBe(expected)
  })

  it('an unknown role holds none of them', () => {
    for (const permission of ['photos:read', 'photos:capture', 'photos:create', 'photos:manage', 'photos:watch'] as const) {
      expect(hasPermission(ROLE_PERMISSIONS, 'jefe_de_algo', permission)).toBe(false)
    }
  })
})

describe('the spoken inventory permissions', () => {
  const matrix: Array<[UserRole, Permission, boolean]> = [
    // Speaking, confirming and discarding: the storekeeper and the obra's resident. An SST reads and cannot.
    [UserRole.STOREKEEPER, 'inventory:record', true],
    [UserRole.RESIDENT, 'inventory:record', true],
    [UserRole.SAFETY_OFFICER, 'inventory:record', false],
    [UserRole.ADMIN, 'inventory:record', false],
    [UserRole.COORDINATOR, 'inventory:record', false],
    [UserRole.QUALITY, 'inventory:record', false],
    [UserRole.REGIONAL_LEADER, 'inventory:record', false],
    [UserRole.OM_TECHNICIAN, 'inventory:record', false],
    // Reading the movements and the balance: the obra's three reporting roles and the admin.
    [UserRole.STOREKEEPER, 'inventory:read', true],
    [UserRole.RESIDENT, 'inventory:read', true],
    [UserRole.SAFETY_OFFICER, 'inventory:read', true],
    [UserRole.ADMIN, 'inventory:read', true],
    [UserRole.COORDINATOR, 'inventory:read', false],
    [UserRole.OM_TECHNICIAN, 'inventory:read', false],
    // What waits for the platform: the admin alone.
    [UserRole.ADMIN, 'inventory:sync', true],
    [UserRole.STOREKEEPER, 'inventory:sync', false],
    [UserRole.RESIDENT, 'inventory:sync', false],
    [UserRole.COORDINATOR, 'inventory:sync', false],
  ]

  it.each(matrix)('%s %s the permission %s', (role, permission, expected) => {
    expect(hasPermission(ROLE_PERMISSIONS, role, permission)).toBe(expected)
  })
})
