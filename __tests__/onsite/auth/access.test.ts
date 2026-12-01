/**
 * @jest-environment node
 */
import { AUTH_ROUTE_PERMISSIONS, ROLE_PERMISSIONS } from '~/config/permissions';
import { pageAccess } from '~/features/auth/access';
import { HomeView } from '~/features/assignments/types';
import { homeFor } from '~/features/assignments/home';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import type { CachedProfile } from '../../../src/onsite/auth/profile-cache';
import {
  canOpen,
  canOpenInSession,
  homeScreen,
} from '../../../src/onsite/auth/access';
import {
  ONSITE_SCREEN_PERMISSIONS,
  OnsiteScreen,
  WEB_PATH_FOR_SCREEN,
} from '../../../src/onsite/navigation/screens';

function userWith(role: UserRole): User {
  return {
    id: 'u1',
    email: 'ana@example.com',
    name: 'Ana',
    role,
    avatar: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

/** A role the backend invented and this app never granted anything to. */
const UNKNOWN_ROLE = { role: 'inventado' } as unknown as Pick<User, 'role'>;
const EMPTY_ROLE = { role: '' } as unknown as Pick<User, 'role'>;

const ALL_SCREENS = Object.values(OnsiteScreen);
const ROLES = Object.values(UserRole);

function profileOf(role: UserRole): CachedProfile {
  return {
    user: userWith(role),
    client: { reportScreen: true, minVersion: null },
    savedAt: '2026-12-01T12:00:00.000Z',
  };
}

describe('canOpen', () => {
  it('each role opens exactly the screens its web pages allow', () => {
    const mirrored = Object.entries(WEB_PATH_FOR_SCREEN) as [
      OnsiteScreen,
      keyof typeof AUTH_ROUTE_PERMISSIONS,
    ][];
    expect(mirrored.length).toBeGreaterThan(0);
    for (const role of ROLES) {
      for (const [screen, path] of mirrored) {
        expect([role, screen, canOpen(userWith(role), screen)]).toEqual([
          role,
          screen,
          pageAccess(userWith(role), path) === 'allowed',
        ]);
      }
    }
  });

  it('an unknown role opens nothing', () => {
    for (const screen of ALL_SCREENS) {
      expect(canOpen(UNKNOWN_ROLE, screen)).toBe(false);
      expect(canOpen(EMPTY_ROLE, screen)).toBe(false);
    }
  });

  it('no user opens nothing', () => {
    for (const screen of ALL_SCREENS) {
      expect(canOpen(null, screen)).toBe(false);
    }
  });

  it('every screen declares a permission', () => {
    const granted = new Set<string>(Object.values(ROLE_PERMISSIONS).flat());
    for (const screen of ALL_SCREENS) {
      const permission = ONSITE_SCREEN_PERMISSIONS[screen];
      expect([screen, typeof permission]).toEqual([screen, 'string']);
      // A permission nobody holds would be a screen nobody can open.
      expect([screen, granted.has(permission)]).toEqual([screen, true]);
    }
    expect(Object.keys(ONSITE_SCREEN_PERMISSIONS).sort()).toEqual(
      [...ALL_SCREENS].sort(),
    );
  });

  it('the native screens and the web pages ask for the same permission', () => {
    for (const [screen, path] of Object.entries(WEB_PATH_FOR_SCREEN) as [
      OnsiteScreen,
      keyof typeof AUTH_ROUTE_PERMISSIONS,
    ][]) {
      expect([screen, ONSITE_SCREEN_PERMISSIONS[screen]]).toEqual([
        screen,
        AUTH_ROUTE_PERMISSIONS[path],
      ]);
    }
  });

  it('the O&M technician, who sees no project, opens none of these screens', () => {
    for (const screen of ALL_SCREENS) {
      expect(canOpen(userWith(UserRole.OM_TECHNICIAN), screen)).toBe(false);
    }
  });
});

describe('canOpenInSession', () => {
  const states: [string, AuthState][] = [
    ['signed out', { status: SessionStatus.SIGNED_OUT, profile: null }],
    ['restoring', { status: SessionStatus.RESTORING, profile: null }],
    [
      'expired, with its profile',
      { status: SessionStatus.EXPIRED, profile: profileOf(UserRole.ADMIN) },
    ],
    ['expired, with none', { status: SessionStatus.EXPIRED, profile: null }],
  ];

  it.each(states)('%s opens no role screen', (_name, state) => {
    for (const screen of ALL_SCREENS) {
      expect(canOpenInSession(state, screen)).toBe(false);
    }
  });

  it('a signed-in person opens what their role allows, and an unknown role nothing', () => {
    const admin: AuthState = {
      status: SessionStatus.SIGNED_IN,
      profile: profileOf(UserRole.ADMIN),
    };
    expect(canOpenInSession(admin, OnsiteScreen.ASIGNACIONES)).toBe(true);
    const stranger: AuthState = {
      status: SessionStatus.SIGNED_IN,
      profile: {
        ...profileOf(UserRole.RESIDENT),
        user: {
          ...userWith(UserRole.RESIDENT),
          role: 'inventado' as unknown as UserRole,
        },
      },
    };
    for (const screen of ALL_SCREENS) {
      expect(canOpenInSession(stranger, screen)).toBe(false);
    }
  });
});

describe('homeScreen', () => {
  const cases: [UserRole, boolean, boolean][] = ROLES.flatMap(role =>
    [true, false].flatMap(
      hasProject =>
        [[role, hasProject, true]] as [UserRole, boolean, boolean][],
    ),
  );

  it.each(cases)('home follows homeFor: %s, project %s', (role, hasProject) => {
    const user = userWith(role);
    const permits = (permission: 'reports:create' | 'board:read') =>
      (ROLE_PERMISSIONS[role] as readonly string[]).includes(permission);
    const view = homeFor({
      canReport: permits('reports:create'),
      canReadBoard: permits('board:read'),
      hasProject,
    });
    const home = homeScreen({ user, hasProject, reportScreen: true });
    const expected: Record<HomeView, OnsiteScreen> = {
      [HomeView.REPORT]: OnsiteScreen.HOY,
      [HomeView.BOARD]: OnsiteScreen.TABLERO,
      [HomeView.CHOOSE_PROJECT]: OnsiteScreen.CUAL_ES_TU_OBRA,
      [HomeView.NOTHING]: OnsiteScreen.MENU,
    };
    expect(home).toBe(expected[view]);
  });

  it('a resident without the pilot flag lands on UsaLaWeb', () => {
    const user = userWith(UserRole.RESIDENT);
    expect(homeScreen({ user, hasProject: true, reportScreen: false })).toBe(
      OnsiteScreen.USA_LA_WEB,
    );
    expect(homeScreen({ user, hasProject: false, reportScreen: false })).toBe(
      OnsiteScreen.USA_LA_WEB,
    );
  });

  it('the board is the home of whoever reads it, flag or not', () => {
    const user = userWith(UserRole.COORDINATOR);
    expect(homeScreen({ user, hasProject: false, reportScreen: false })).toBe(
      OnsiteScreen.TABLERO,
    );
  });

  it('being outdated never changes where the app opens', () => {
    const user = userWith(UserRole.RESIDENT);
    const state = { user, hasProject: true, reportScreen: true };
    // `outdated` is not an input any more: a band says so, the home stays.
    expect(homeScreen(state)).toBe(OnsiteScreen.HOY);
    const withExtra: typeof state = Object.assign({}, state, {
      outdated: true,
    });
    expect(homeScreen(withExtra)).toBe(OnsiteScreen.HOY);
  });

  it('an unknown role has nothing: the menu that says «No tienes acceso.»', () => {
    const user = {
      ...userWith(UserRole.RESIDENT),
      role: 'inventado' as unknown as UserRole,
    };
    expect(homeScreen({ user, hasProject: true, reportScreen: true })).toBe(
      OnsiteScreen.MENU,
    );
  });
});
