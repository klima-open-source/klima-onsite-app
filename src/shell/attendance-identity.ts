import { ATTENDANCE_BRIDGE_TIMEOUT_MS } from '../facial/bridge';
import { databaseService } from '../facial/services/DatabaseService';
import {
  getCurrentUser,
  getRegisteredIds,
  isDemoMode,
} from '../facial/services/SessionService';
import type { LinkIdentity } from '../onsite/account/link-identity';

/**
 * The one door from the Klima code to the attendance profile's cédula — the
 * only file outside `src/facial` allowed to import its database and session
 * services (`__tests__/repo/module-boundaries.test.ts`). Read-only: it writes
 * nothing, and on a phone with no current profile it opens nothing, so
 * `zentrack.db` is never created for a phone that only has this app.
 *
 * `today` is the Bogotá day (`YYYY-MM-DD`). Null when there is no profile to
 * link — none, the demo's, or a database that does not answer in time.
 */
export async function readLinkIdentity(
  today: string,
): Promise<LinkIdentity | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), ATTENDANCE_BRIDGE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([read(today), deadline]);
  } catch {
    // Nothing is said of why: an error from the database must not carry a person's data into a log.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function read(today: string): Promise<LinkIdentity | null> {
  if (isDemoMode()) return null;
  const [registered, current] = await Promise.all([
    getRegisteredIds(),
    getCurrentUser(),
  ]);
  // Without a profile the database is never opened: opening it would create it.
  if (current === null || !registered.includes(current)) return null;
  await databaseService.initialize();
  const persona = databaseService.getPersonaById(current);
  if (!persona) return null;
  const marks = databaseService.getRegistros({
    persona_id: current,
    fecha_inicio: today,
    fecha_fin: today,
  });
  return {
    personaId: persona.id,
    name: persona.nombre,
    cedula: persona.cedula,
    markedToday: marks.length > 0,
  };
}
