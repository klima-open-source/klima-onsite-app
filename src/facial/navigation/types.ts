import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RecognitionResult } from '../types';

// Params shared by the post-recognition flow: RegistroComentario forwards them
// verbatim to ResultadoReconocimiento, adding the captured observación.
export type CheckInFlowParams = {
  resultado: RecognitionResult;
  proyecto_id: number;
  tipo: 'Entrada' | 'Salida';
  coordinates?: {
    latitude: number;
    longitude: number;
  } | null;
  photoPath?: string | null;
  withinRadius?: boolean;
  locationMessage?: string;
};

// Single flat navigator — one params map for all screens
export type RootStackParams = {
  Login: undefined;
  SwitchAccount: undefined;
  // next: 'edit' = verificar rostro solo para autorizar la edición (no inicia sesión)
  Onboarding: { mode: 'register' } | { mode: 'verify'; personaId: number; next?: 'edit' };
  EditarCuenta: { personaId: number };
  Dashboard: undefined;
  Profile: { persona_id: number; proyecto_id?: number };
  Calendar: { persona_id: number };
  ReconocimientoFacial: { proyecto_id: number; tipo?: 'Entrada' | 'Salida' };
  RegistroComentario: CheckInFlowParams;
  ResultadoReconocimiento: CheckInFlowParams & { observacion?: string | null };
};

export type RootScreenProps<T extends keyof RootStackParams> =
  NativeStackScreenProps<RootStackParams, T>;

// Legacy aliases — all screens keep importing AuthScreenProps/AppScreenProps unchanged
export type AuthStackParams = RootStackParams;
export type AppStackParams = RootStackParams;
export type AuthScreenProps<T extends keyof RootStackParams> = RootScreenProps<T>;
export type AppScreenProps<T extends keyof RootStackParams> = RootScreenProps<T>;
