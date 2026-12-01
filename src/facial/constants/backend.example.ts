// Copy this file to backend.ts and fill in real values.
// backend.ts is gitignored — never commit real tokens.
// SOLO secretos y endpoints aquí. Los parámetros de red (timeouts, batch)
// viven versionados en network.ts — no agregarlos a este archivo: las copias
// locales de backend.ts no se actualizan con git pull y un campo faltante
// llega como undefined al build sin que nada falle en compilación.
export const BACKEND = {
  PUBLISH_TOKEN: 'your-api-token-here',
  PUBLISH_ENDPOINT: 'https://your-api.example.com/api/people/checkinout/register/',
  PROJECT_LIST_ENDPOINT: 'https://your-api.example.com/api/project/project_list/',
  PROJECT_LIST_AUTHORIZATION: 'token your-project-list-token-here',
  // OPCIONALES — listado de sedes (check-in contra sedes de la empresa).
  // DEJARLAS COMENTADAS hasta tener el endpoint real: la app solo muestra sedes
  // cuando AMBAS existen y no están vacías. Descomentarlas con el placeholder
  // puesto activaría las sedes contra una URL falsa y, de paso, apagaría el
  // sembrado de 3 sedes de prueba que se hace en desarrollo (__DEV__).
  // BRANCH_LIST_ENDPOINT: 'https://your-api.example.com/api/branch/branch_list/',
  // BRANCH_LIST_AUTHORIZATION: 'token your-branch-list-token-here',
} as const;
