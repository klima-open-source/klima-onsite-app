import { databaseService } from './DatabaseService';
import {
  clearActiveLugarTipo,
  clearActiveProjectId,
  clearCurrentUser,
  setActiveLugarTipo,
  setActiveProjectId,
  setCurrentUser,
  setDemoMode,
} from './SessionService';
import { getBogotaDate } from '../utils/dateUtils';

const APP_REVIEW_ACCESS_CODE = 'SOLE-REVIEW-3CDA6EAE9A5A';
const DEMO_CEDULA = 'DEMO-APPLE-REVIEW';
const DEMO_PROJECT_REMOTE_ID = '__app_review_demo__';
const DEMO_BRANCH_REMOTE_ID = '__app_review_demo_sede__';

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function validateDemoAccessCode(value: string): boolean {
  return value.trim().toUpperCase() === APP_REVIEW_ACCESS_CODE;
}

export async function startDemoSession(): Promise<void> {
  databaseService.deleteDemoData(DEMO_CEDULA, [DEMO_PROJECT_REMOTE_ID, DEMO_BRANCH_REMOTE_ID]);

  databaseService.upsertUbicacionFromBackend(
    'proyecto',
    DEMO_PROJECT_REMOTE_ID,
    'Proyecto Solar Demo',
    null,
    null,
    null
  );
  databaseService.upsertUbicacionFromBackend(
    'sede',
    DEMO_BRANCH_REMOTE_ID,
    'Sede Principal Demo',
    null,
    null,
    null
  );
  const project = databaseService
    .getAllProyectos()
    .find(item => item.remote_id === DEMO_PROJECT_REMOTE_ID);
  if (!project) throw new Error('No se pudo crear el proyecto de demostración.');

  const personaId = databaseService.insertPersona({
    nombre: 'Andrea Martínez',
    cedula: DEMO_CEDULA,
    rol: 'Técnica de campo',
  });
  databaseService.updatePersonaConsent(personaId, new Date().toISOString(), 'demo');

  const today = getBogotaDate();
  const cursor = new Date(`${today}T12:00:00.000Z`);
  let seededDays = 0;
  for (let offset = 1; seededDays < 12 && offset < 30; offset++) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const day = cursor.getUTCDay();
    if (day === 0 || day === 6) continue;

    const fecha = isoDate(cursor);
    const entradaId = databaseService.insertRegistro({
      persona_id: personaId,
      proyecto_id: project.id,
      tipo: 'Entrada',
      fecha,
      hora: seededDays % 4 === 0 ? '07:42' : '07:55',
      nombre_snapshot: 'Andrea Martínez',
      cedula_snapshot: DEMO_CEDULA,
      observacion: seededDays === 0 ? 'Inicio de turno en campo.' : null,
    });
    databaseService.markRegistroEnviado(entradaId);

    // Leave one historical day incomplete so reviewers can inspect both states.
    if (seededDays !== 4) {
      const salidaId = databaseService.insertRegistro({
        persona_id: personaId,
        proyecto_id: project.id,
        tipo: 'Salida',
        fecha,
        hora: seededDays % 3 === 0 ? '18:20' : '17:35',
        nombre_snapshot: 'Andrea Martínez',
        cedula_snapshot: DEMO_CEDULA,
        observacion: seededDays === 0 ? 'Actividad finalizada.' : null,
      });
      databaseService.markRegistroEnviado(salidaId);
    }
    seededDays++;
  }

  await setCurrentUser(personaId);
  await setActiveProjectId(project.id);
  await setActiveLugarTipo('proyecto');
  setDemoMode(true);
}

export async function endDemoSession(): Promise<void> {
  setDemoMode(false);
  await Promise.all([clearCurrentUser(), clearActiveProjectId(), clearActiveLugarTipo()]);
  databaseService.deleteDemoData(DEMO_CEDULA, [DEMO_PROJECT_REMOTE_ID, DEMO_BRANCH_REMOTE_ID]);
}

export function clearAbandonedDemoData(): void {
  databaseService.deleteDemoData(DEMO_CEDULA, [DEMO_PROJECT_REMOTE_ID, DEMO_BRANCH_REMOTE_ID]);
}
