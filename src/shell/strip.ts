import { SessionStatus } from '../onsite/auth/auth-service';
import { OnsiteScreen } from '../onsite/navigation/screens';
import type { RootStackParams } from '../facial/navigation/types';
import { STRIP_TEXTS } from './texts';

export enum ShellStripKind {
  ACTIVATE = 'activate',
  BACK_TO_KLIMA = 'back_to_klima',
}

export interface ShellStrip {
  kind: ShellStripKind;
  label: string;
}

/** The attendance screens that show the strip: the ones where nothing is in progress. */
const STRIP_ROUTES: ReadonlySet<keyof RootStackParams> = new Set([
  'Login',
  'Dashboard',
]);

/**
 * The 56 dp strip under the attendance stack. Only on its Login and Dashboard;
 * never over a camera, the consent or a result. Without a session the Login
 * offers to enter with a cédula; with one, Login and Dashboard offer the way
 * back (to the board for the office). A restoring or expired session counts as
 * one: the way back leads to where the person can enter again.
 */
export function shellStripFor(state: {
  facialRoute: keyof RootStackParams | null;
  session: SessionStatus;
  home: OnsiteScreen | null;
}): ShellStrip | null {
  const { facialRoute, session, home } = state;
  if (facialRoute === null || !STRIP_ROUTES.has(facialRoute)) return null;
  if (session === SessionStatus.SIGNED_OUT) {
    return facialRoute === 'Login'
      ? { kind: ShellStripKind.ACTIVATE, label: STRIP_TEXTS.activate }
      : null;
  }
  return {
    kind: ShellStripKind.BACK_TO_KLIMA,
    label:
      home === OnsiteScreen.TABLERO
        ? STRIP_TEXTS.backToBoard
        : STRIP_TEXTS.backToHome,
  };
}
