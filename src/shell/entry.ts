import { landingFor, LandingKind } from '../onsite/auth/access';
import { SessionStatus } from '../onsite/auth/auth-service';
import { isEndedDevice, isIdleDevice } from '../onsite/auth/session-kind';
import { SessionKind, sessionKind } from '../onsite/auth/session-kind';
import type { AuthState } from '../onsite/auth/auth-service';
import { nativeHome } from '../onsite/navigation/native-screens';
import type { KlimaStart } from '../onsite/navigation/types';
import { isOutdated } from '../onsite/version';
import { ShellRoute } from './types';

/**
 * Where the app opens. A phone with face profiles and no account opens
 * straight on attendance, as 1.3.3 did. Any session — restoring, expired or
 * live — opens on Klima; otherwise Inicio. The one exception is the phone's own
 * account (a field person's) that the server ended — her entry moved to another
 * phone, or it was retired: there is nothing in Klima to open, so it opens
 * «Entrar a reportar», which says so. Attendance is always one tap away from there.
 */
export function firstRoute(state: {
  session: SessionStatus;
  hasFacialProfiles: boolean;
  /** The expired session was the phone's own account's. */
  endedAccount?: boolean;
}): ShellRoute {
  if (state.endedAccount) return ShellRoute.CEDULA;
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

/**
 * Whether the phone's own account no longer holds her person: the server ended its session, or it answered a renewal
 * with an account that lost her (she entered on another phone, her access was restored, she was retired). The
 * session itself is kept (nothing was revoked): entering again takes it over.
 */
export function endedAccountOf(auth: AuthState): boolean {
  if (auth.profile === null) return false;
  if (auth.status === SessionStatus.EXPIRED) {
    return sessionKind(auth.profile) === SessionKind.DEVICE;
  }
  return auth.status === SessionStatus.SIGNED_IN && isEndedDevice(auth.profile);
}

/**
 * The status the shell routes by. A phone's own account that no person has entered with is made only to count the
 * attempts: for where the app opens, who may go where and the strip, it is no session.
 */
export function routingStatusOf(auth: AuthState): SessionStatus {
  return auth.status === SessionStatus.SIGNED_IN && isIdleDevice(auth.profile)
    ? SessionStatus.SIGNED_OUT
    : auth.status;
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
    session: routingStatusOf(auth),
    hasFacialProfiles: (state.faceProfiles ?? 0) > 0,
    endedAccount: endedAccountOf(auth),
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
  /** The sign-in form has the focus or something typed in it. */
  signInEditing?: boolean;
}): ShellRoute | null {
  const { from, to, current } = change;
  if (from === to) return null;
  // A restore that finishes while someone types a different account's email must not
  // take the form from under their fingers: signing in routes by itself (`onSignedIn`).
  if (
    from === SessionStatus.RESTORING &&
    current === ShellRoute.ENTRAR &&
    change.signInEditing
  ) {
    return null;
  }
  // Signing in on «Entrar» or an entry with a cédula (or on Inicio) opens Klima.
  if (
    to === SessionStatus.SIGNED_IN &&
    (current === ShellRoute.ENTRAR ||
      current === ShellRoute.CEDULA ||
      current === ShellRoute.PRIMERA_VEZ ||
      current === ShellRoute.INICIO)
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
