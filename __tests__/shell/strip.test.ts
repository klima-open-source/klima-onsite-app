/**
 * @jest-environment node
 */
import { AccountPhase } from '../../src/onsite/account/account-phase';
import { SessionStatus } from '../../src/onsite/auth/auth-service';
import { OnsiteScreen } from '../../src/onsite/navigation/screens';
import type { RootStackParams } from '../../src/facial/navigation/types';
import { ShellStripKind, shellStripFor } from '../../src/shell/strip';
import { STRIP_TEXTS } from '../../src/shell/texts';

const ROUTES: Array<keyof RootStackParams> = [
  'Login',
  'SwitchAccount',
  'Onboarding',
  'EditarCuenta',
  'Dashboard',
  'Profile',
  'Calendar',
  'ReconocimientoFacial',
  'RegistroComentario',
  'ResultadoReconocimiento',
];

const SESSIONS = Object.values(SessionStatus);

describe('shellStripFor', () => {
  it('without a session the attendance Login offers to activate an account', () => {
    expect(
      shellStripFor({
        facialRoute: 'Login',
        session: SessionStatus.SIGNED_OUT,
        home: null,
      }),
    ).toEqual({ kind: ShellStripKind.ACTIVATE, label: STRIP_TEXTS.activate });
  });

  it('without a session the Dashboard has no strip', () => {
    expect(
      shellStripFor({
        facialRoute: 'Dashboard',
        session: SessionStatus.SIGNED_OUT,
        home: null,
      }),
    ).toBeNull();
  });

  it('with a session Login and Dashboard offer the way back, to the board for the office', () => {
    for (const facialRoute of ['Login', 'Dashboard'] as const) {
      expect(
        shellStripFor({
          facialRoute,
          session: SessionStatus.SIGNED_IN,
          home: OnsiteScreen.HOY,
        }),
      ).toEqual({
        kind: ShellStripKind.BACK_TO_KLIMA,
        label: STRIP_TEXTS.backToHome,
      });
      expect(
        shellStripFor({
          facialRoute,
          session: SessionStatus.SIGNED_IN,
          home: OnsiteScreen.TABLERO,
        }),
      ).toEqual({
        kind: ShellStripKind.BACK_TO_KLIMA,
        label: STRIP_TEXTS.backToBoard,
      });
    }
  });

  it('a restoring or expired session also gets the way back', () => {
    for (const session of [SessionStatus.RESTORING, SessionStatus.EXPIRED]) {
      expect(
        shellStripFor({ facialRoute: 'Login', session, home: null })?.kind,
      ).toBe(ShellStripKind.BACK_TO_KLIMA);
    }
  });

  it('a phone’s own account that has claimed no one is as a phone with no session: the Login offers to activate', () => {
    expect(
      shellStripFor({
        facialRoute: 'Login',
        session: SessionStatus.SIGNED_IN,
        home: null,
        account: AccountPhase.IDLE,
      }),
    ).toEqual({ kind: ShellStripKind.ACTIVATE, label: STRIP_TEXTS.activate });
    expect(
      shellStripFor({
        facialRoute: 'Dashboard',
        session: SessionStatus.SIGNED_IN,
        home: null,
        account: AccountPhase.IDLE,
      }),
    ).toBeNull();
  });

  it('while the account waits, Login and Dashboard offer the way back to its own screen', () => {
    for (const facialRoute of ['Login', 'Dashboard'] as const) {
      expect(
        shellStripFor({
          facialRoute,
          session: SessionStatus.SIGNED_IN,
          home: null,
          account: AccountPhase.WAITING,
        }),
      ).toEqual({
        kind: ShellStripKind.BACK_TO_KLIMA,
        label: STRIP_TEXTS.backToAccount,
      });
    }
  });

  it('no strip over the cameras, the consent or the result', () => {
    const covered = ROUTES.filter(
      route => route !== 'Login' && route !== 'Dashboard',
    );
    for (const session of SESSIONS) {
      for (const facialRoute of covered) {
        expect([
          facialRoute,
          session,
          shellStripFor({ facialRoute, session, home: null }),
        ]).toEqual([facialRoute, session, null]);
      }
    }
  });
});
