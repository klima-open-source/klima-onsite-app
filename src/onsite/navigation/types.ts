import type { ReportMoment } from '~/features/reports/types';
import type { Landing, LandingKind } from '../auth/access';

/**
 * Klima's own stack. `CASA` shows whatever the session decides (the role's
 * home, the restoring skeleton, «No tienes acceso.» or the expired-session
 * door). The reporter's home opens the others over it, never more than two
 * levels deep: Casa → Qué contar · Avisos · Mi registro → Qué registra la app ·
 * Mi cuenta. Back (the header's arrow or the phone's) returns one level.
 */
export enum OnsiteRoute {
  CASA = 'Casa',
  GUIA = 'Guia',
  AVISOS = 'Avisos',
  REGISTRO = 'Registro',
  QUE_REGISTRA = 'QueRegistra',
  CUENTA = 'Cuenta',
}

export type OnsiteStackParams = {
  [OnsiteRoute.CASA]: undefined;
  /** The moment of the report on the home: its five points (the closing one plans tomorrow). */
  [OnsiteRoute.GUIA]: { moment: ReportMoment };
  [OnsiteRoute.AVISOS]: undefined;
  [OnsiteRoute.REGISTRO]: undefined;
  [OnsiteRoute.QUE_REGISTRA]: undefined;
  [OnsiteRoute.CUENTA]: undefined;
};

/** What Klima's first room shows: a screen that exists natively, or one of the session's own states. */
export type KlimaStart = Exclude<Landing, { kind: LandingKind.SIGNED_OUT }>;
