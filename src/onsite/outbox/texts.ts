/**
 * Texts of the outbox copied verbatim from Klima; `texts-parity.test.ts`
 * compares each with its source in `web/`.
 */
export const OUTBOX_COPIED_TEXTS = {
  /** `web/app/features/reports/services/outbox-gateway.ts`: a review the phone stopped waiting for. */
  reviewTimedOut: 'La revisión tardó demasiado.',
} as const;

/** Texts of the outbox written for the app. PROPUESTOS: the owner approves them. */
export const OUTBOX_TEXTS = {
  /** Why the last try stopped, for anything that passes (no answer, a server error, the phone busy): never a library's own words. */
  retryLater: 'No se pudo enviar todavía. Se intenta de nuevo solo.',
} as const;
