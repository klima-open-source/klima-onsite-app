import type { ReportMoment, ReportType } from '~/features/reports/types';
import type { Landing, LandingKind } from '../auth/access';

/**
 * Klima's own stack. `CASA` shows whatever the session decides (the role's
 * home, the restoring skeleton, «No tienes acceso.» or the expired-session
 * door). The reporter's home (and the store's) opens the others over it,
 * never more than two levels deep: Casa → Qué contar · Avisos · Mi registro →
 * Qué registra la app · Mi cuenta. Back (the header's arrow or the phone's)
 * returns one level.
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
  /** The report on the home and its moment: its own points, in that moment's words (the closing one plans tomorrow). */
  [OnsiteRoute.GUIA]: { moment: ReportMoment; type: ReportType };
  [OnsiteRoute.AVISOS]: undefined;
  [OnsiteRoute.REGISTRO]: undefined;
  [OnsiteRoute.QUE_REGISTRA]: undefined;
  [OnsiteRoute.CUENTA]: undefined;
};

/** What Klima's first room shows: a screen that exists natively, or one of the session's own states. */
export type KlimaStart = Exclude<Landing, { kind: LandingKind.SIGNED_OUT }>;
