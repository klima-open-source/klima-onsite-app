import { AUTH_ROUTE_PERMISSIONS } from '~/config/permissions';
import type { Permission } from '~/config/permissions';

export enum OnsiteScreen {
  HOY = 'Hoy',
  CUAL_ES_TU_OBRA = 'CualEsTuObra',
  USA_LA_WEB = 'UsaLaWeb',
  MENU = 'Menu',
  OFICINA = 'Oficina',
  RANKING = 'Ranking',
  TABLERO = 'Tablero',
  DIA = 'Dia',
  CRONOGRAMA = 'Cronograma',
  AVISOS = 'Avisos',
  AVISO_NUEVO = 'AvisoNuevo',
  USO = 'Uso',
  ASIGNACIONES = 'Asignaciones',
}

/** Every screen names its permission; a missing one does not compile, and a screen without one is not registered. */
export const ONSITE_SCREEN_PERMISSIONS: Record<OnsiteScreen, Permission> = {
  [OnsiteScreen.HOY]: 'reports:create',
  [OnsiteScreen.CUAL_ES_TU_OBRA]: 'reports:create',
  [OnsiteScreen.USA_LA_WEB]: 'projects:read',
  [OnsiteScreen.MENU]: 'projects:read',
  [OnsiteScreen.OFICINA]: 'notices:read',
  [OnsiteScreen.RANKING]: 'ranking:read',
  [OnsiteScreen.TABLERO]: 'board:read',
  [OnsiteScreen.DIA]: 'board:read',
  [OnsiteScreen.CRONOGRAMA]: 'board:read',
  [OnsiteScreen.AVISOS]: 'notices:send',
  [OnsiteScreen.AVISO_NUEVO]: 'notices:send',
  [OnsiteScreen.USO]: 'usage:read',
  [OnsiteScreen.ASIGNACIONES]: 'assignments:manage',
};

/** The web page a screen mirrors: where «Abrir en el navegador» goes while it is not native yet. */
export const WEB_PATH_FOR_SCREEN: Partial<
  Record<OnsiteScreen, keyof typeof AUTH_ROUTE_PERMISSIONS>
> = {
  // `Hoy` has no entry: it is stricter than the web's «/» (which sends whoever
  // cannot report to the board), so it would not mirror that page's permission.
  [OnsiteScreen.USA_LA_WEB]: '/',
  [OnsiteScreen.OFICINA]: '/oficina',
  [OnsiteScreen.RANKING]: '/ranking',
  [OnsiteScreen.TABLERO]: '/tablero',
  [OnsiteScreen.CRONOGRAMA]: '/cronograma',
  [OnsiteScreen.AVISOS]: '/avisos',
  [OnsiteScreen.USO]: '/uso',
  [OnsiteScreen.ASIGNACIONES]: '/asignaciones',
};
