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
 * changes it: a band says so.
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
