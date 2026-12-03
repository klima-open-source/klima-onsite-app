/**
 * @jest-environment node
 */
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import { canOpen, LandingKind } from '../../src/onsite/auth/access';
import { SessionStatus } from '../../src/onsite/auth/auth-service';
import type { AuthState } from '../../src/onsite/auth/auth-service';
import type { CachedProfile } from '../../src/onsite/auth/profile-cache';
import { OnsiteScreen } from '../../src/onsite/navigation/screens';
import { NATIVE_SCREENS } from '../../src/onsite/navigation/native-screens';
import {
  decideEntry,
  firstRoute,
  routeAfterAccountChange,
  routeAfterSessionChange,
} from '../../src/shell/entry';
import { ShellRoute } from '../../src/shell/types';

const APP_VERSION = '1.4.0';

function userWith(role: UserRole | string): User {
  return {
    id: 'u1',
    email: 'ana@example.com',
    name: 'Ana',
    role: role as UserRole,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function profileFor(
  role: UserRole | string,
  reportScreen: boolean,
  minVersion: string | null,
): CachedProfile {
  return {
    user: userWith(role),
    client: { reportScreen, minVersion },
    savedAt: '2026-12-01T12:00:00.000Z',
  };
}

const ROLES: string[] = [...Object.values(UserRole), 'inventado', ''];
const FACE_PROFILES: Array<number | null> = [null, 0, 1, 3];
const MIN_VERSIONS: Array<string | null> = [
  null,
  '',
  'basura',
  '1.4.0',
  '9.0.0',
];

/** Every session the provider can hand over, for every role, pilot flag and minimum version. */
function everySession(): AuthState[] {
  const states: AuthState[] = [
    { status: SessionStatus.SIGNED_OUT, profile: null },
    { status: SessionStatus.RESTORING, profile: null },
    { status: SessionStatus.EXPIRED, profile: null },
  ];
  for (const role of ROLES) {
    for (const reportScreen of [true, false]) {
      for (const minVersion of MIN_VERSIONS) {
        const profile = profileFor(role, reportScreen, minVersion);
        states.push({ status: SessionStatus.SIGNED_IN, profile });
        states.push({ status: SessionStatus.EXPIRED, profile });
      }
    }
  }
  return states;
}

function everyDecision() {
  return everySession().flatMap(auth =>
    FACE_PROFILES.flatMap(faceProfiles =>
      [true, false].map(hasProject => ({
        auth,
        faceProfiles,
        hasProject,
        decision: decideEntry({
          auth,
          faceProfiles,
          hasProject,
          appVersion: APP_VERSION,
        }),
      })),
    ),
  );
}

describe('firstRoute', () => {
  it('a phone with face profiles and no session opens on attendance, as 1.3.3 did', () => {
    expect(
      firstRoute({
        session: SessionStatus.SIGNED_OUT,
        hasFacialProfiles: true,
      }),
    ).toBe(ShellRoute.ASISTENCIA);
  });

  it('an empty phone opens on Inicio, where MARCAR ASISTENCIA comes first', () => {
    expect(
      firstRoute({
        session: SessionStatus.SIGNED_OUT,
        hasFacialProfiles: false,
      }),
    ).toBe(ShellRoute.INICIO);
  });

  it.each([
    SessionStatus.SIGNED_IN,
    SessionStatus.EXPIRED,
    SessionStatus.RESTORING,
  ])('%s, with or without face profiles, opens on Klima', session => {
    for (const hasFacialProfiles of [true, false]) {
      expect(firstRoute({ session, hasFacialProfiles })).toBe(ShellRoute.KLIMA);
    }
  });

  it('a bridge that cannot read counts as no profiles', () => {
    const decision = decideEntry({
      auth: { status: SessionStatus.SIGNED_OUT, profile: null },
      faceProfiles: null,
      hasProject: false,
      appVersion: APP_VERSION,
    });
    expect(decision.route).toBe(ShellRoute.INICIO);
    expect(decision).toEqual(
      decideEntry({
        auth: { status: SessionStatus.SIGNED_OUT, profile: null },
        faceProfiles: 0,
        hasProject: false,
        appVersion: APP_VERSION,
      }),
    );
  });
});

describe('decideEntry over the whole state grid', () => {
  const grid = everyDecision();

  it('covers a grid worth the name', () => {
    expect(grid.length).toBeGreaterThan(1000);
  });

  it('the route depends only on the session and on whether there are face profiles', () => {
    for (const { auth, faceProfiles, decision } of grid) {
      expect(decision.route).toBe(
        firstRoute({
          session: auth.status,
          hasFacialProfiles: (faceProfiles ?? 0) > 0,
        }),
      );
    }
  });

  it('RESTORING is neither signed out nor a role: Klima skeleton, whatever the phone has', () => {
    const restoring = grid.filter(
      ({ auth }) => auth.status === SessionStatus.RESTORING,
    );
    expect(restoring.length).toBeGreaterThan(0);
    for (const { decision } of restoring) {
      expect(decision.route).toBe(ShellRoute.KLIMA);
      expect(decision.klima).toEqual({ kind: LandingKind.RESTORING });
      expect(decision.outdated).toBe(false);
    }
  });

  it('EXPIRED with a null profile is the door to Entrar, never an empty role menu', () => {
    const expired = grid.filter(
      ({ auth }) =>
        auth.status === SessionStatus.EXPIRED && auth.profile === null,
    );
    expect(expired.length).toBeGreaterThan(0);
    for (const { decision } of expired) {
      expect(decision.klima).toEqual({
        kind: LandingKind.EXPIRED,
        email: null,
      });
    }
  });

  it('EXPIRED with a profile keeps who it was, and still names no role screen', () => {
    const expired = grid.filter(
      ({ auth }) =>
        auth.status === SessionStatus.EXPIRED && auth.profile !== null,
    );
    for (const { decision } of expired) {
      expect(decision.klima).toEqual({
        kind: LandingKind.EXPIRED,
        email: 'ana@example.com',
      });
    }
  });

  it('only SIGNED_IN lands on a role screen, one that exists natively and that its role opens', () => {
    for (const { auth, decision } of grid) {
      const onScreen = decision.klima?.kind === LandingKind.SCREEN;
      expect(onScreen).toBe(
        auth.status === SessionStatus.SIGNED_IN && canOpenSomething(auth),
      );
      if (decision.klima?.kind === LandingKind.SCREEN) {
        expect(NATIVE_SCREENS.has(decision.klima.screen)).toBe(true);
      }
    }
  });

  it('a role with no native home gets «No tienes acceso.», never a menu', () => {
    const noHome = grid.filter(
      ({ auth }) =>
        auth.status === SessionStatus.SIGNED_IN &&
        [UserRole.OM_TECHNICIAN, 'inventado', ''].includes(
          auth.profile.user.role,
        ),
    );
    expect(noHome.length).toBeGreaterThan(0);
    for (const { decision } of noHome) {
      expect(decision.klima).toEqual({ kind: LandingKind.NO_ACCESS });
    }
  });

  it('a resident with the pilot on and a project lands on the reporter home; without either, on «Usa la web»', () => {
    const residents = grid.filter(
      ({ auth }) =>
        auth.status === SessionStatus.SIGNED_IN &&
        auth.profile.user.role === UserRole.RESIDENT,
    );
    expect(residents.length).toBeGreaterThan(0);
    for (const { auth, hasProject, decision } of residents) {
      const pilot =
        auth.status === SessionStatus.SIGNED_IN &&
        auth.profile.client.reportScreen;
      expect(decision.klima).toEqual({
        kind: LandingKind.SCREEN,
        screen:
          pilot && hasProject ? OnsiteScreen.HOY : OnsiteScreen.USA_LA_WEB,
      });
    }
  });

  it('the office lands on the menu, whose rows open the web', () => {
    for (const role of [
      UserRole.ADMIN,
      UserRole.COORDINATOR,
      UserRole.QUALITY,
      UserRole.REGIONAL_LEADER,
    ]) {
      const decision = decideEntry({
        auth: {
          status: SessionStatus.SIGNED_IN,
          profile: profileFor(role, true, null),
        },
        faceProfiles: 0,
        hasProject: false,
        appVersion: APP_VERSION,
      });
      expect(decision.klima).toEqual({
        kind: LandingKind.SCREEN,
        screen: OnsiteScreen.MENU,
      });
    }
  });

  it('being outdated never changes where the app opens, and only a known profile can say so', () => {
    for (const entry of grid) {
      const { auth, decision } = entry;
      if (auth.profile === null) {
        expect(decision.outdated).toBe(false);
        continue;
      }
      const same = decideEntry({
        auth: {
          ...auth,
          profile: {
            ...auth.profile,
            client: { ...auth.profile.client, minVersion: null },
          },
        } as AuthState,
        faceProfiles: entry.faceProfiles,
        hasProject: entry.hasProject,
        appVersion: APP_VERSION,
      });
      expect({ ...decision, outdated: false }).toEqual(same);
      expect(decision.outdated).toBe(
        auth.profile.client.minVersion === '9.0.0',
      );
    }
  });

  it('signed out has no Klima room: it opens on attendance or Inicio', () => {
    const signedOut = grid.filter(
      ({ auth }) => auth.status === SessionStatus.SIGNED_OUT,
    );
    expect(signedOut.length).toBeGreaterThan(0);
    for (const { decision } of signedOut) {
      expect(decision.klima).toBeNull();
      expect(decision.route).not.toBe(ShellRoute.KLIMA);
    }
  });
});

function canOpenSomething(auth: AuthState): boolean {
  if (auth.status !== SessionStatus.SIGNED_IN) return false;
  return (
    canOpen(auth.profile.user, OnsiteScreen.USA_LA_WEB) ||
    canOpen(auth.profile.user, OnsiteScreen.MENU)
  );
}

describe('routeAfterSessionChange', () => {
  const change = (
    from: SessionStatus,
    to: SessionStatus,
    current: ShellRoute,
    hasFacialProfiles = false,
  ) => routeAfterSessionChange({ from, to, current, hasFacialProfiles });

  it('signing in on Entrar or Inicio opens Klima', () => {
    for (const current of [ShellRoute.ENTRAR, ShellRoute.INICIO]) {
      expect(
        change(SessionStatus.SIGNED_OUT, SessionStatus.SIGNED_IN, current),
      ).toBe(ShellRoute.KLIMA);
      expect(
        change(SessionStatus.EXPIRED, SessionStatus.SIGNED_IN, current),
      ).toBe(ShellRoute.KLIMA);
    }
  });

  it('a restore that finishes never pulls someone out of attendance', () => {
    expect(
      change(
        SessionStatus.RESTORING,
        SessionStatus.SIGNED_IN,
        ShellRoute.ASISTENCIA,
      ),
    ).toBeNull();
    expect(
      change(
        SessionStatus.RESTORING,
        SessionStatus.EXPIRED,
        ShellRoute.ASISTENCIA,
      ),
    ).toBeNull();
  });

  it('signing out on Klima leaves it, to attendance when the phone has profiles and to Inicio otherwise', () => {
    expect(
      change(
        SessionStatus.SIGNED_IN,
        SessionStatus.SIGNED_OUT,
        ShellRoute.KLIMA,
      ),
    ).toBe(ShellRoute.INICIO);
    expect(
      change(
        SessionStatus.SIGNED_IN,
        SessionStatus.SIGNED_OUT,
        ShellRoute.KLIMA,
        true,
      ),
    ).toBe(ShellRoute.ASISTENCIA);
  });

  it('a restore that finishes while the sign-in form is being edited leaves the form alone', () => {
    const restored = (signInEditing: boolean) =>
      routeAfterSessionChange({
        from: SessionStatus.RESTORING,
        to: SessionStatus.SIGNED_IN,
        current: ShellRoute.ENTRAR,
        hasFacialProfiles: false,
        signInEditing,
      });
    expect(restored(true)).toBeNull();
    expect(restored(false)).toBe(ShellRoute.KLIMA);
  });

  it('editing only protects the form from a restore: a real sign-in still opens Klima', () => {
    expect(
      routeAfterSessionChange({
        from: SessionStatus.SIGNED_OUT,
        to: SessionStatus.SIGNED_IN,
        current: ShellRoute.ENTRAR,
        hasFacialProfiles: false,
        signInEditing: true,
      }),
    ).toBe(ShellRoute.KLIMA);
  });

  it('a restore that ends signed out leaves Klima too', () => {
    expect(
      change(
        SessionStatus.RESTORING,
        SessionStatus.SIGNED_OUT,
        ShellRoute.KLIMA,
      ),
    ).toBe(ShellRoute.INICIO);
  });

  it('nothing else moves anyone', () => {
    expect(
      change(
        SessionStatus.SIGNED_IN,
        SessionStatus.SIGNED_IN,
        ShellRoute.KLIMA,
      ),
    ).toBeNull();
    expect(
      change(SessionStatus.SIGNED_IN, SessionStatus.EXPIRED, ShellRoute.KLIMA),
    ).toBeNull();
  });
});

describe('the phone’s own account in the entry decision', () => {
  function deviceProfile(
    account: AccountStatus | null,
    role: UserRole | '' = '',
  ): CachedProfile {
    return {
      user: { ...userWith(role), email: '' },
      client: { reportScreen: true, minVersion: null, account },
      savedAt: '2026-12-04T12:00:00.000Z',
    };
  }
  const signedIn = (profile: CachedProfile): AuthState => ({
    status: SessionStatus.SIGNED_IN,
    profile,
  });
  const decide = (auth: AuthState, faceProfiles: number | null = null) =>
    decideEntry({
      auth,
      faceProfiles,
      hasProject: false,
      appVersion: APP_VERSION,
    });

  it('an account waiting on something opens its own screen, with or without attendance profiles', () => {
    for (const account of [
      AccountStatus.PENDING,
      AccountStatus.ACTIVE,
      AccountStatus.REJECTED,
      AccountStatus.DEACTIVATED,
    ]) {
      for (const faceProfiles of [null, 0, 3]) {
        expect(
          decide(signedIn(deviceProfile(account)), faceProfiles),
        ).toMatchObject({
          route: ShellRoute.ESPERA,
          klima: null,
        });
      }
    }
  });

  it('an account that has claimed no one opens as a phone with no session: Inicio, or attendance with profiles', () => {
    for (const account of [AccountStatus.UNCLAIMED, null]) {
      expect(decide(signedIn(deviceProfile(account)), 0).route).toBe(
        ShellRoute.INICIO,
      );
      expect(decide(signedIn(deviceProfile(account)), null).route).toBe(
        ShellRoute.INICIO,
      );
      expect(decide(signedIn(deviceProfile(account)), 2).route).toBe(
        ShellRoute.ASISTENCIA,
      );
    }
  });

  it('an account with a role opens the home of its role, as any session does', () => {
    const decision = decide(
      signedIn(deviceProfile(AccountStatus.ACTIVE, UserRole.STOREKEEPER)),
    );
    expect(decision.route).toBe(ShellRoute.KLIMA);
    expect(decision.klima).toMatchObject({ kind: LandingKind.SCREEN });
  });

  it('a device session the server ended opens the account’s own screen', () => {
    expect(
      decide({
        status: SessionStatus.EXPIRED,
        profile: deviceProfile(AccountStatus.PENDING),
      }).route,
    ).toBe(ShellRoute.ESPERA);
  });

  it('an email session decides exactly as before, whatever account state a profile carries', () => {
    for (const role of ROLES) {
      const email = profileFor(role, true, null);
      const withAccount: CachedProfile = {
        ...email,
        client: { ...email.client, account: AccountStatus.PENDING },
      };
      expect(decide(signedIn(withAccount), 1)).toEqual(
        decide(signedIn(email), 1),
      );
    }
  });

  it('«Esperando aprobación» follows the account and nothing else is ever moved', () => {
    expect(
      routeAfterAccountChange({
        current: ShellRoute.ESPERA,
        target: ShellRoute.KLIMA,
      }),
    ).toBe(ShellRoute.KLIMA);
    expect(
      routeAfterAccountChange({
        current: ShellRoute.ESPERA,
        target: ShellRoute.INICIO,
      }),
    ).toBe(ShellRoute.INICIO);
    expect(
      routeAfterAccountChange({
        current: ShellRoute.ESPERA,
        target: ShellRoute.ESPERA,
      }),
    ).toBeNull();
    for (const current of [
      ShellRoute.ASISTENCIA,
      ShellRoute.ACTIVAR,
      ShellRoute.ENTRAR,
      ShellRoute.INICIO,
      ShellRoute.KLIMA,
    ]) {
      for (const target of Object.values(ShellRoute)) {
        expect([
          current,
          target,
          routeAfterAccountChange({ current, target }),
        ]).toEqual([current, target, null]);
      }
    }
  });
});

describe('the home of an approved account that reports', () => {
  function approved(
    account: AccountStatus,
    role: UserRole | '',
    reportScreen: boolean,
  ): AuthState {
    return {
      status: SessionStatus.SIGNED_IN,
      profile: {
        user: { ...userWith(role), email: '' },
        client: { reportScreen, minVersion: null, account },
        savedAt: '2026-12-04T12:00:00.000Z',
        claimantPersonaId: 1,
      },
    };
  }
  const decide = (auth: AuthState) =>
    decideEntry({
      auth,
      faceProfiles: 1,
      hasProject: true,
      appVersion: APP_VERSION,
    });

  it('an active account with a reporting role (the server now says reportScreen) lands on its report, not on «Usa la web»', () => {
    for (const role of [
      UserRole.RESIDENT,
      UserRole.SAFETY_OFFICER,
      UserRole.STOREKEEPER,
    ]) {
      const decision = decide(approved(AccountStatus.ACTIVE, role, true));
      expect(decision.route).toBe(ShellRoute.KLIMA);
      expect(decision.klima).toMatchObject({ kind: LandingKind.SCREEN });
      expect(JSON.stringify(decision.klima)).not.toContain(
        OnsiteScreen.USA_LA_WEB,
      );
    }
  });

  it('without the server’s switch the same account is sent to the web: the phone follows what the server says', () => {
    const decision = decide(
      approved(AccountStatus.ACTIVE, UserRole.STOREKEEPER, false),
    );
    expect(JSON.stringify(decision.klima)).toContain(OnsiteScreen.USA_LA_WEB);
  });

  it('pending, unclaimed, refused and deactivated accounts have no home: the server gives them no role, and they do not land on one', () => {
    for (const account of [
      AccountStatus.PENDING,
      AccountStatus.UNCLAIMED,
      AccountStatus.REJECTED,
      AccountStatus.DEACTIVATED,
    ]) {
      const decision = decide(approved(account, '', false));
      expect(decision.klima).toBeNull();
      expect(decision.route).not.toBe(ShellRoute.KLIMA);
    }
  });
});
