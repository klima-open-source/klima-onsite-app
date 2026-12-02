import type { NavigatorScreenParams } from '@react-navigation/native';
import type { OnsiteScreen } from '../onsite/navigation/screens';
import type { OnsiteStackParams } from '../onsite/navigation/types';
import type { RootStackParams } from '../facial/navigation/types';

export enum ShellRoute {
  INICIO = 'Inicio',
  ASISTENCIA = 'Asistencia',
  ENTRAR = 'Entrar',
  KLIMA = 'Klima',
  /** Development builds only: what the shared Klima domain needs from this phone's engine. */
  DIAGNOSTICO = 'Diagnostico',
  /** Development builds only: the signed-in screens with sample data. */
  GALERIA = 'Galeria',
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
  [ShellRoute.DIAGNOSTICO]: undefined;
  [ShellRoute.GALERIA]: undefined;
};
