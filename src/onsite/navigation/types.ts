import type { ReportMoment, ReportType } from '~/features/reports/types';
import type { Landing, LandingKind } from '../auth/access';
import type { PhotoFlowMode } from '../photo-day/photo-day';

/**
 * Klima's own stack. `CASA` shows whatever the session decides (the role's
 * home, the restoring skeleton, «No tienes acceso.» or the expired-session
 * door). The reporter's home (and the store's) opens the others over it,
 * never more than two levels deep: Casa → Jornada · Qué contar · Avisos · Mi
 * registro → Qué registra la app · Mi cuenta; «Foto del día» and «Inventario» open from their cards over the Casa. Back (the header's arrow or the
 * phone's) returns one level; MARCAR, on «Jornada», leaves for attendance,
 * whose way back lands on the Casa.
 */
export enum OnsiteRoute {
  CASA = 'Casa',
  JORNADA = 'Jornada',
  GUIA = 'Guia',
  AVISOS = 'Avisos',
  REGISTRO = 'Registro',
  QUE_REGISTRA = 'QueRegistra',
  CUENTA = 'Cuenta',
  FOTO = 'Foto',
  INVENTARIO = 'Inventario',
}

export type OnsiteStackParams = {
  [OnsiteRoute.CASA]: undefined;
  [OnsiteRoute.JORNADA]: undefined;
  /** The report on the home and its moment: its own points, in that moment's words (the closing one plans tomorrow). */
  [OnsiteRoute.GUIA]: { moment: ReportMoment; type: ReportType };
  [OnsiteRoute.AVISOS]: undefined;
  [OnsiteRoute.REGISTRO]: undefined;
  [OnsiteRoute.QUE_REGISTRA]: undefined;
  [OnsiteRoute.CUENTA]: undefined;
  /** «Foto del día»: taking the photo of the point the card asked about, or creating a point. */
  [OnsiteRoute.FOTO]: { mode: PhotoFlowMode };
  /** «Inventario»: the storekeeper's spoken stock movements, opened from its card over the Casa. */
  [OnsiteRoute.INVENTARIO]: undefined;
};

/** What Klima's first room shows: a screen that exists natively, or one of the session's own states. */
export type KlimaStart = Exclude<Landing, { kind: LandingKind.SIGNED_OUT }>;
