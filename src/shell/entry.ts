import { landingFor, LandingKind } from '../onsite/auth/access';
import { SessionStatus } from '../onsite/auth/auth-service';
import type { AuthState } from '../onsite/auth/auth-service';
import { nativeHome } from '../onsite/navigation/native-screens';
import type { KlimaStart } from '../onsite/navigation/types';
import { isOutdated } from '../onsite/version';
import { ShellRoute } from './types';

/**
 * Where the app opens. A phone with face profiles and no account opens
 * straight on attendance, as 1.3.3 did. Any session — restoring, expired or
 * live — opens on Klima; otherwise Inicio.
 */
export function firstRoute(state: {
  session: SessionStatus;
  hasFacialProfiles: boolean;
}): ShellRoute {
  switch (state.session) {
    case SessionStatus.SIGNED_IN:
    case SessionStatus.EXPIRED:
    case SessionStatus.RESTORING:
      return ShellRoute.KLIMA;
    case SessionStatus.SIGNED_OUT:
      return state.hasFacialProfiles
        ? ShellRoute.ASISTENCIA
        : ShellRoute.INICIO;
  }
}

export interface EntryDecision {
  route: ShellRoute;
  /** Only when `route` is KLIMA. */
  klima: KlimaStart | null;
  /** A band says so; nothing about where the app opens or what it sends changes. */
  outdated: boolean;
}

/**
 * The whole entry decision, pure: session × face profiles on the phone ×
 * role × project × pilot flag × version. `faceProfiles` is how many the
 * attendance bridge counted, or `null` when it could not read (the same as
 * none: the app still opens). Only a signed-in session lands on a role screen.
 */
export function decideEntry(state: {
  auth: AuthState;
  faceProfiles: number | null;
  hasProject: boolean;
  appVersion: string;
}): EntryDecision {
  const { auth } = state;
  const route = firstRoute({
    session: auth.status,
    hasFacialProfiles: (state.faceProfiles ?? 0) > 0,
  });
  const outdated =
    auth.profile !== null &&
    isOutdated(state.appVersion, auth.profile.client.minVersion);
  if (route !== ShellRoute.KLIMA) return { route, klima: null, outdated };
  const landing = landingFor(auth, { hasProject: state.hasProject });
  if (landing.kind === LandingKind.SIGNED_OUT) {
    // Unreachable (KLIMA only for a session); kept as a closed case rather than a cast.
    return { route: ShellRoute.INICIO, klima: null, outdated };
  }
  return {
    route,
    klima:
      landing.kind === LandingKind.SCREEN
        ? { kind: LandingKind.SCREEN, screen: nativeHome(landing.screen) }
        : landing,
    outdated,
  };
}

/** What a person can always do from where the app opened. */
export enum EntryAction {
  MARK_ATTENDANCE = 'mark_attendance',
  SIGN_IN = 'sign_in',
  SIGN_OUT = 'sign_out',
}

/**
 * The paths that are visible from the first screen, at most one tap away
 * (the strip, the menu, the «¿Tarda mucho?» request): every state has
 * attendance and a way to sign in or out. A test walks every state.
 */
export function entryActions(decision: EntryDecision): EntryAction[] {
  if (decision.route === ShellRoute.INICIO) {
    return [EntryAction.MARK_ATTENDANCE, EntryAction.SIGN_IN];
  }
  if (decision.route === ShellRoute.ASISTENCIA) {
    // Attendance itself, and the strip that offers the account.
    return [EntryAction.MARK_ATTENDANCE, EntryAction.SIGN_IN];
  }
  const klima = decision.klima;
  switch (klima?.kind) {
    case LandingKind.RESTORING:
    case LandingKind.EXPIRED:
      return [EntryAction.MARK_ATTENDANCE, EntryAction.SIGN_IN];
    default:
      return [EntryAction.MARK_ATTENDANCE, EntryAction.SIGN_OUT];
  }
}

/**
 * Where a change of session sends the person, when it must. The state can
 * change after the first render (RESTORING → SIGNED_IN/EXPIRED), so nothing
 * irreversible is decided by the first one: only three moves are made, and
 * never away from the attendance module someone is using.
 */
export function routeAfterSessionChange(change: {
  from: SessionStatus;
  to: SessionStatus;
  current: ShellRoute;
  hasFacialProfiles: boolean;
}): ShellRoute | null {
  const { from, to, current } = change;
  if (from === to) return null;
  // Signing in on «Entrar» (or on Inicio) opens Klima.
  if (
    to === SessionStatus.SIGNED_IN &&
    (current === ShellRoute.ENTRAR || current === ShellRoute.INICIO)
  ) {
    return ShellRoute.KLIMA;
  }
  // Signing out on Klima leaves it, to wherever a signed-out phone opens.
  if (to === SessionStatus.SIGNED_OUT && current === ShellRoute.KLIMA) {
    return firstRoute({
      session: SessionStatus.SIGNED_OUT,
      hasFacialProfiles: change.hasFacialProfiles,
    });
  }
  return null;
}
