import type { NavigatorScreenParams } from '@react-navigation/native';
import type { OnsiteScreen } from '../onsite/navigation/screens';
import type { OnsiteStackParams } from '../onsite/navigation/types';
import type { RootStackParams } from '../facial/navigation/types';
import type { GalleryRoute } from '../onsite/dev-gallery/GalleryScreen';

export enum ShellRoute {
  INICIO = 'Inicio',
  ASISTENCIA = 'Asistencia',
  ENTRAR = 'Entrar',
  KLIMA = 'Klima',
  /** «Entrar a reportar»: a field person's cédula and PIN, from the profile of attendance. */
  CEDULA = 'Cedula',
  /** «Primera vez»: the temporary key, and the PIN chosen. */
  PRIMERA_VEZ = 'PrimeraVez',
  /** Development builds only: what the shared Klima domain needs from this phone's engine. */
  DIAGNOSTICO = 'Diagnostico',
}

/** Who opened the attendance module, and so whether a finished mark links and returns (T2.16). */
export enum AttendanceOrigin {
  ENTRY = 'entry',
  MINE = 'mine',
  OTHER = 'other',
}

export type ShellStackParams = {
  [ShellRoute.INICIO]: undefined;
  /** `origin` always; the nested screen only to open one of attendance's own (T2.16). */
  [ShellRoute.ASISTENCIA]:
    | ({ origin: AttendanceOrigin } & Partial<
        NavigatorScreenParams<RootStackParams>
      >)
    | undefined;
  [ShellRoute.ENTRAR]: { email?: string; next?: OnsiteScreen } | undefined;
  [ShellRoute.KLIMA]: NavigatorScreenParams<OnsiteStackParams> | undefined;
  [ShellRoute.CEDULA]: undefined;
  [ShellRoute.PRIMERA_VEZ]: undefined;
  [ShellRoute.DIAGNOSTICO]: undefined;
} & {
  /** Development builds only: its name lives with the gallery, never in a release bundle. */
  [Route in GalleryRoute]: undefined;
};
