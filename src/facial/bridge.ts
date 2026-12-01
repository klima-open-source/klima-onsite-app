import { MarkKind } from '../day/types';
import type { DayMark } from '../day/types';
import { publishPendingRegistros } from './services/BackendService';
import { databaseService } from './services/DatabaseService';
import {
  getCurrentUser,
  getRegisteredIds,
  isDemoMode,
} from './services/SessionService';

export interface AttendanceProfile {
  personaId: number;
  name: string;
}

export interface AttendanceSnapshot {
  profiles: readonly AttendanceProfile[];
  /** The attendance module's current user (SessionService.getCurrentUser). */
  currentPersonaId: number | null;
  /** Unsent marks of every profile on this phone: publishing sends them all. */
  waiting: number;
}

export interface AttendanceSendResult {
  published: number;
  attempted: number;
  failed: boolean;
}

/**
 * What the rest of the app may know about attendance. It never loads the face
 * models, never asks for the location, and never carries a cédula, a template,
 * a photo or a coordinate out of the module. Reading is local, but not inert:
 * `snapshot` and `marks` call `databaseService.initialize()`, which on a phone
 * that never used attendance creates `zentrack.db`, migrates it and seeds its
 * first place. `sendPending` is the one that is neither read-only nor local: it
 * is the publish of «Sincronizar» — it uses the network and marks rows as sent.
 */
export interface AttendanceBridge {
  /** null when zentrack.db does not open or does not answer in time: the caller shows no attendance and goes on. */
  snapshot(): Promise<AttendanceSnapshot | null>;
  /** From `fromDate` to `toDate` (YYYY-MM-DD, Bogotá), oldest first. Empty on any failure. */
  marks(
    personaId: number,
    fromDate: string,
    toDate: string,
  ): Promise<readonly DayMark[]>;
  /** The very publish of «Sincronizar» (single flight). Does nothing in demo mode. */
  sendPending(): Promise<AttendanceSendResult>;
}

export const ATTENDANCE_BRIDGE_TIMEOUT_MS = 1_500;

const WARN_SCOPE = 'attendance-bridge';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** Colombia has no daylight saving time: the stored wall time is always UTC-5. */
const BOGOTA_OFFSET = '-05:00';

/** What happened, never to whom. */
function warn(what: string): void {
  console.warn(WARN_SCOPE, what);
}

/** The work or `null`, whichever comes first; an exception is `null` too. */
async function withinDeadline<T>(
  operation: string,
  work: () => Promise<T>,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => {
      warn(`${operation} timed out`);
      resolve(null);
    }, ATTENDANCE_BRIDGE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work(), deadline]);
  } catch {
    warn(`${operation} failed`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readSnapshot(): Promise<AttendanceSnapshot> {
  await databaseService.initialize();
  const [ids, currentPersonaId] = await Promise.all([
    getRegisteredIds(),
    getCurrentUser(),
  ]);
  const profiles = ids.flatMap(id => {
    const persona = databaseService.getPersonaById(id);
    return persona ? [{ personaId: persona.id, name: persona.nombre }] : [];
  });
  const waiting = databaseService
    .getRegistros({})
    .filter(registro => !registro.enviado).length;
  return { profiles, currentPersonaId, waiting };
}

async function readMarks(
  personaId: number,
  fromDate: string,
  toDate: string,
): Promise<DayMark[]> {
  await databaseService.initialize();
  return databaseService
    .getRegistros({
      persona_id: personaId,
      fecha_inicio: fromDate,
      fecha_fin: toDate,
    })
    .map(registro => ({
      kind: registro.tipo === 'Entrada' ? MarkKind.ENTRADA : MarkKind.SALIDA,
      at: `${registro.fecha}T${registro.hora}${BOGOTA_OFFSET}`,
      sent: registro.enviado,
    }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

export function createAttendanceBridge(): AttendanceBridge {
  return {
    snapshot: () => withinDeadline('snapshot', readSnapshot),

    async marks(personaId, fromDate, toDate) {
      if (!DATE_PATTERN.test(fromDate) || !DATE_PATTERN.test(toDate)) return [];
      const marks = await withinDeadline('marks', () =>
        readMarks(personaId, fromDate, toDate),
      );
      return marks ?? [];
    },

    // Not raced against the deadline: a publish takes as long as its uploads
    // do, and has its own timeouts; cutting it short here would only lie.
    async sendPending() {
      if (isDemoMode()) return { published: 0, attempted: 0, failed: false };
      try {
        // Nobody may have opened the database yet: publishing reads it.
        await databaseService.initialize();
        const result = await publishPendingRegistros();
        return {
          published: result.published,
          attempted: result.attempted,
          failed: result.errors.length > 0,
        };
      } catch {
        warn('sendPending failed');
        return { published: 0, attempted: 0, failed: true };
      }
    },
  };
}
