import { AccountPhase, accountPhaseOf } from '../onsite/account/account-phase';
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
 * live — opens on Klima; otherwise Inicio. The phone's own account (a field
 * person's) is the one exception: while it waits on something it opens its
 * own screen, and while it has claimed no one it counts as no session at all.
 * Attendance is always one tap away from there.
 */
export function firstRoute(state: {
  session: SessionStatus;
  hasFacialProfiles: boolean;
  account?: AccountPhase;
}): ShellRoute {
  const account = state.account ?? AccountPhase.NONE;
  if (account === AccountPhase.WAITING) return ShellRoute.ESPERA;
  const session =
    account === AccountPhase.IDLE ? SessionStatus.SIGNED_OUT : state.session;
  switch (session) {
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
    account: accountPhaseOf(auth),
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

/**
 * «Esperando aprobación» follows the account: it goes to where the account now
 * leads (Klima once approved, attendance or Inicio once the claim is withdrawn).
 * Nothing else is ever moved from here — never attendance, never the form
 * (which is also opened to send a refused claim again, while the account is
 * still «rechazada»), never a screen the person is using.
 */
export function routeAfterAccountChange(change: {
  current: ShellRoute;
  /** `decideEntry(...).route` for the session as it is now. */
  target: ShellRoute;
}): ShellRoute | null {
  const { current, target } = change;
  return current === ShellRoute.ESPERA && target !== ShellRoute.ESPERA
    ? target
    : null;
}
