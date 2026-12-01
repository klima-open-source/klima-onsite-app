import { ROLE_PERMISSIONS } from '~/config/permissions';
import { hasPermission } from '~/core/permissions';
import { homeFor } from '~/features/assignments/home';
import { HomeView } from '~/features/assignments/types';
import type { User } from '~/types/user';
import { ONSITE_SCREEN_PERMISSIONS, OnsiteScreen } from '../navigation/screens';
import { SessionStatus } from './auth-service';
import type { AuthState } from './auth-service';

/**
 * Whether this person's role opens the screen. Deny by default: no user, an
 * unknown role or a role without the screen's permission opens nothing.
 */
export function canOpen(
  user: Pick<User, 'role'> | null,
  screen: OnsiteScreen,
): boolean {
  if (!user) return false;
  return hasPermission(
    ROLE_PERMISSIONS,
    user.role,
    ONSITE_SCREEN_PERMISSIONS[screen],
  );
}

/**
 * The same question asked of the session. Only a live session opens role
 * screens: signed out, restoring (no profile yet) and expired (the profile is
 * kept to show who owns the outbox, never to open a screen) open none.
 */
export function canOpenInSession(
  state: AuthState,
  screen: OnsiteScreen,
): boolean {
  if (state.status !== SessionStatus.SIGNED_IN) return false;
  return canOpen(state.profile.user, screen);
}

/**
 * Where the app opens, as the web decides it (`homeFor`). Being outdated never
 * changes it: a band says so. It may name a screen this person cannot open
 * (MENU for a role with nothing): the shell asks `landingFor`, never this.
 */
export function homeScreen(state: {
  user: User;
  hasProject: boolean;
  reportScreen: boolean;
}): OnsiteScreen {
  const { user, hasProject, reportScreen } = state;
  switch (
    homeFor({
      canReport: hasPermission(ROLE_PERMISSIONS, user.role, 'reports:create'),
      canReadBoard: hasPermission(ROLE_PERMISSIONS, user.role, 'board:read'),
      hasProject,
    })
  ) {
    case HomeView.REPORT:
      return reportScreen ? OnsiteScreen.HOY : OnsiteScreen.USA_LA_WEB;
    case HomeView.BOARD:
      return OnsiteScreen.TABLERO;
    case HomeView.CHOOSE_PROJECT:
      return reportScreen
        ? OnsiteScreen.CUAL_ES_TU_OBRA
        : OnsiteScreen.USA_LA_WEB;
    case HomeView.NOTHING:
      return OnsiteScreen.MENU;
  }
}

export enum LandingKind {
  SCREEN = 'screen',
  NO_ACCESS = 'no-access',
  /** Tokens and no profile yet: neither signed out nor a role. */
  RESTORING = 'restoring',
  SIGNED_OUT = 'signed-out',
  /** The server ended the session; `email` is whose it was, when the profile is still known. */
  EXPIRED = 'expired',
}

export type Landing =
  | { kind: LandingKind.SCREEN; screen: OnsiteScreen }
  | { kind: LandingKind.NO_ACCESS }
  | { kind: LandingKind.RESTORING }
  | { kind: LandingKind.SIGNED_OUT }
  | { kind: LandingKind.EXPIRED; email: string | null };

/**
 * What the shell opens for this session. Only a live session lands on a role
 * screen — its home when the role can open it, otherwise «No tienes acceso.»
 * (the O&M technician today, an unknown or empty role; never a menu the role
 * cannot open). Restoring, signed out and expired never name a screen: each is
 * its own kind, so the compiler makes every caller cover it.
 */
export function landingFor(
  auth: AuthState,
  context: { hasProject: boolean },
): Landing {
  switch (auth.status) {
    case SessionStatus.SIGNED_IN: {
      const { user } = auth.profile;
      const screen = homeScreen({
        user,
        hasProject: context.hasProject,
        reportScreen: auth.profile.client.reportScreen,
      });
      return canOpen(user, screen)
        ? { kind: LandingKind.SCREEN, screen }
        : { kind: LandingKind.NO_ACCESS };
    }
    case SessionStatus.RESTORING:
      return { kind: LandingKind.RESTORING };
    case SessionStatus.EXPIRED:
      return {
        kind: LandingKind.EXPIRED,
        email: auth.profile?.user.email ?? null,
      };
    case SessionStatus.SIGNED_OUT:
      return { kind: LandingKind.SIGNED_OUT };
  }
}
