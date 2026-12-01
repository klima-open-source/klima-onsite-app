// Parámetros de red versionados en git. Aquí NO van secretos: tokens y
// endpoints viven en backend.ts (gitignoreado, copia por máquina).
//
// Motivo: estos valores antes vivían en backend.ts y una copia desactualizada
// en la máquina de build (p. ej. el Mac que compila iOS) dejaba
// UPLOAD_TIMEOUT_MS en undefined → setTimeout(abort, undefined) abortaba cada
// subida al instante. Metro no valida tipos, así que el build compilaba igual.
export const NETWORK = {
  // GET de JSON (lista de proyectos).
  TIMEOUT_MS: 10_000,
  // Subida multipart con foto: necesita más margen en enlaces débiles.
  UPLOAD_TIMEOUT_MS: 60_000,
  // Máximo de registros pendientes por ciclo de publicación.
  BATCH_SIZE: 100,
} as const;
