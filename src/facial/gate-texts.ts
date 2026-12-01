/** Proposed copy (UX §4.4) for the screen the attendance module shows while it prepares itself. */
export const GATE_TEXTS = {
  loading: 'Preparando la asistencia…',
  loadingFirstTime: 'La primera vez puede tardar hasta un minuto.',
  loadingSlow: 'Sigue preparando. No cierres la app.',
  failed: 'No se pudo preparar la asistencia.',
  reportsSafe: 'Tus reportes no se ven afectados.',
  detail: (message: string) => `Detalle: ${message}`,
  retry: 'REINTENTAR',
  back: 'VOLVER',
} as const;

/** After this long the gate adds «Sigue preparando…»: copying the model on the first start is the slow part. */
export const GATE_SLOW_AFTER_MS = 8_000;
