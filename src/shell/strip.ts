import { AccountPhase } from '../onsite/account/account-phase';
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
 * never over a camera, the consent or a result. Without a session — or with a
 * phone's own account that has claimed no one — the Login offers to activate
 * an account; with a session, Login and Dashboard offer the way back (to the
 * board for the office, to the account's own screen while it waits). A
 * restoring or expired session counts as one: the way back leads to where the
 * person can enter again.
 */
export function shellStripFor(state: {
  facialRoute: keyof RootStackParams | null;
  session: SessionStatus;
  home: OnsiteScreen | null;
  /** What the phone's own account is doing; `NONE` (the default) for everyone else. */
  account?: AccountPhase;
}): ShellStrip | null {
  const { facialRoute, session, home } = state;
  const account = state.account ?? AccountPhase.NONE;
  if (facialRoute === null || !STRIP_ROUTES.has(facialRoute)) return null;
  if (session === SessionStatus.SIGNED_OUT || account === AccountPhase.IDLE) {
    return facialRoute === 'Login'
      ? { kind: ShellStripKind.ACTIVATE, label: STRIP_TEXTS.activate }
      : null;
  }
  if (account === AccountPhase.WAITING) {
    return {
      kind: ShellStripKind.BACK_TO_KLIMA,
      label: STRIP_TEXTS.backToAccount,
    };
  }
  return {
    kind: ShellStripKind.BACK_TO_KLIMA,
    label:
      home === OnsiteScreen.TABLERO
        ? STRIP_TEXTS.backToBoard
        : STRIP_TEXTS.backToHome,
  };
}
