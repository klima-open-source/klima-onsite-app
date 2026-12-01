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
  landingFor,
  LandingKind,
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

  it('the native-only screens ask for what the plan says', () => {
    expect({
      [OnsiteScreen.HOY]: ONSITE_SCREEN_PERMISSIONS[OnsiteScreen.HOY],
      [OnsiteScreen.CUAL_ES_TU_OBRA]:
        ONSITE_SCREEN_PERMISSIONS[OnsiteScreen.CUAL_ES_TU_OBRA],
      [OnsiteScreen.MENU]: ONSITE_SCREEN_PERMISSIONS[OnsiteScreen.MENU],
      [OnsiteScreen.DIA]: ONSITE_SCREEN_PERMISSIONS[OnsiteScreen.DIA],
      [OnsiteScreen.AVISO_NUEVO]:
        ONSITE_SCREEN_PERMISSIONS[OnsiteScreen.AVISO_NUEVO],
    }).toEqual({
      Hoy: 'reports:create',
      CualEsTuObra: 'reports:create',
      Menu: 'projects:read',
      Dia: 'board:read',
      AvisoNuevo: 'notices:send',
    });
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

  it('being outdated is not an input: the home takes only user, project and pilot flag', () => {
    const user = userWith(UserRole.RESIDENT);
    // @ts-expect-error `outdated` no longer exists on the state (UX amendment T1.6)
    const withOutdated = {
      user,
      hasProject: true,
      reportScreen: true,
      outdated: true,
    } satisfies Parameters<typeof homeScreen>[0];
    expect(homeScreen(withOutdated)).toBe(
      homeScreen({ user, hasProject: true, reportScreen: true }),
    );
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

function signedIn(user: User, reportScreen: boolean): AuthState {
  return {
    status: SessionStatus.SIGNED_IN,
    profile: {
      user,
      client: { reportScreen, minVersion: null },
      savedAt: '2026-11-30T12:00:00.000Z',
    },
  };
}

describe('landingFor', () => {
  const NO_ACCESS = { kind: LandingKind.NO_ACCESS };

  it.each([true, false])(
    'the O&M technician and an unknown role land on no-access, project %s',
    hasProject => {
      const users = [
        userWith(UserRole.OM_TECHNICIAN),
        {
          ...userWith(UserRole.RESIDENT),
          role: 'inventado' as unknown as UserRole,
        },
        { ...userWith(UserRole.RESIDENT), role: '' as unknown as UserRole },
      ];
      for (const user of users) {
        for (const reportScreen of [true, false]) {
          expect(
            landingFor(signedIn(user, reportScreen), { hasProject }),
          ).toEqual(NO_ACCESS);
        }
        expect(canOpen(user, OnsiteScreen.MENU)).toBe(false);
      }
    },
  );

  it('every other role lands on a screen it can open', () => {
    const others = ROLES.filter(role => role !== UserRole.OM_TECHNICIAN);
    for (const role of others) {
      for (const hasProject of [true, false]) {
        for (const reportScreen of [true, false]) {
          const user = userWith(role);
          const landing = landingFor(signedIn(user, reportScreen), {
            hasProject,
          });
          expect([role, hasProject, reportScreen, landing.kind]).toEqual([
            role,
            hasProject,
            reportScreen,
            LandingKind.SCREEN,
          ]);
          if (landing.kind === LandingKind.SCREEN) {
            expect(canOpen(user, landing.screen)).toBe(true);
          }
        }
      }
    }
  });

  it('only a signed-in session lands on a screen; the others are their own kinds', () => {
    const profile: CachedProfile = {
      user: userWith(UserRole.ADMIN),
      client: { reportScreen: true, minVersion: null },
      savedAt: '2026-11-30T12:00:00.000Z',
    };
    const context = { hasProject: true };
    expect(
      landingFor({ status: SessionStatus.RESTORING, profile: null }, context),
    ).toEqual({ kind: LandingKind.RESTORING });
    expect(
      landingFor({ status: SessionStatus.SIGNED_OUT, profile: null }, context),
    ).toEqual({ kind: LandingKind.SIGNED_OUT });
    expect(
      landingFor({ status: SessionStatus.EXPIRED, profile: null }, context),
    ).toEqual({ kind: LandingKind.EXPIRED, email: null });
    expect(
      landingFor({ status: SessionStatus.EXPIRED, profile }, context),
    ).toEqual({ kind: LandingKind.EXPIRED, email: 'ana@example.com' });
  });
});
