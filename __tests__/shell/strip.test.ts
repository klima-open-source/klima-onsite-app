/**
 * @jest-environment node
 */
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
  it('without a session the attendance Login offers to sign in', () => {
    expect(
      shellStripFor({
        facialRoute: 'Login',
        session: SessionStatus.SIGNED_OUT,
        home: null,
      }),
    ).toEqual({ kind: ShellStripKind.SIGN_IN, label: STRIP_TEXTS.signIn });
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
        label: STRIP_TEXTS.backToHoy,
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

  it('no strip while the attendance stack is not on screen yet', () => {
    for (const session of SESSIONS) {
      expect(
        shellStripFor({ facialRoute: null, session, home: null }),
      ).toBeNull();
    }
  });
});
