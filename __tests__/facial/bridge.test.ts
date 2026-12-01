/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { MarkKind } from '../../src/day/types';
import {
  ATTENDANCE_BRIDGE_TIMEOUT_MS,
  createAttendanceBridge,
} from '../../src/facial/bridge';
import { publishPendingRegistros } from '../../src/facial/services/BackendService';
import { databaseService } from '../../src/facial/services/DatabaseService';
import { locationService } from '../../src/facial/services/LocationService';
import { mlService } from '../../src/facial/services/MLService';
import {
  getCurrentUser,
  getRegisteredIds,
  isDemoMode,
} from '../../src/facial/services/SessionService';

jest.mock('../../src/facial/services/DatabaseService', () => ({
  databaseService: {
    initialize: jest.fn(),
    getRegistros: jest.fn(),
    getPersonaById: jest.fn(),
    getUnpublishedRegistros: jest.fn(),
    markRegistroEnviado: jest.fn(),
    insertRegistro: jest.fn(),
  },
}));
jest.mock('../../src/facial/services/SessionService', () => ({
  getRegisteredIds: jest.fn(),
  getCurrentUser: jest.fn(),
  isDemoMode: jest.fn(),
}));
jest.mock('../../src/facial/services/BackendService', () => ({
  publishPendingRegistros: jest.fn(),
}));
jest.mock('../../src/facial/services/MLService', () => ({
  mlService: { loadModels: jest.fn(), isReady: jest.fn() },
}));
jest.mock('../../src/facial/services/LocationService', () => ({
  locationService: { startWatch: jest.fn(), stopWatch: jest.fn() },
}));

const db = databaseService as unknown as Record<string, jest.Mock>;

const ANA = {
  id: 7,
  nombre: 'Ana Torres',
  cedula: '1020304050',
  rol: 'Residente',
  embedding: new Float32Array([0.1, 0.2]),
  embedding_norm: 1,
  foto_frente: '/documents/ana.jpg',
  created_at: '2026-01-01',
  consent_accepted_at: '2026-01-01T00:00:00Z',
  consent_version: '2',
};
const LUIS = { ...ANA, id: 9, nombre: 'Luis Peña', cedula: '9988776655' };

function registro(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    persona_id: 7,
    proyecto_id: 3,
    tipo: 'Entrada',
    fecha: '2026-12-01',
    hora: '07:05:09',
    elapsed_ms: 123,
    boot_count: 4,
    auto_time_off: false,
    nombre_snapshot: 'Ana Torres',
    cedula_snapshot: '1020304050',
    latitud: 4.6,
    longitud: -74.1,
    enviado: false,
    foto_path: '/documents/registros/a.jpg',
    observacion: 'llegué temprano',
    lugar_tipo_snapshot: 'proyecto',
    lugar_remote_id_snapshot: 'remote-1',
    ...overrides,
  };
}

let warn: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  db.initialize.mockResolvedValue(undefined);
  db.getRegistros.mockReturnValue([]);
  db.getPersonaById.mockImplementation((id: number) =>
    id === 7 ? ANA : id === 9 ? LUIS : null,
  );
  (getRegisteredIds as jest.Mock).mockResolvedValue([7, 9]);
  (getCurrentUser as jest.Mock).mockResolvedValue(7);
  (isDemoMode as jest.Mock).mockReturnValue(false);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  warn.mockRestore();
});

describe('attendance bridge', () => {
  it('never loads the face models nor touches location', async () => {
    db.getRegistros.mockReturnValue([registro()]);
    const bridge = createAttendanceBridge();

    await bridge.snapshot();
    await bridge.marks(7, '2026-12-01', '2026-12-01');
    await bridge.sendPending();

    for (const fn of [
      mlService.loadModels,
      mlService.isReady,
      locationService.startWatch,
      locationService.stopWatch,
    ]) {
      expect(fn).not.toHaveBeenCalled();
    }
    const source = fs.readFileSync(
      path.resolve(__dirname, '../../src/facial/bridge.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/MLService|LocationService/);
  });

  it('is read only: it never writes a mark nor flags one as sent', async () => {
    db.getRegistros.mockReturnValue([registro()]);
    const bridge = createAttendanceBridge();

    await bridge.snapshot();
    await bridge.marks(7, '2026-12-01', '2026-12-01');

    expect(db.insertRegistro).not.toHaveBeenCalled();
    expect(db.markRegistroEnviado).not.toHaveBeenCalled();
    expect(db.getUnpublishedRegistros).not.toHaveBeenCalled();
  });

  it('returns null when the attendance database does not open, without throwing', async () => {
    db.initialize.mockRejectedValue(new Error('disco lleno'));
    const bridge = createAttendanceBridge();

    await expect(bridge.snapshot()).resolves.toBeNull();
    await expect(bridge.marks(7, '2026-12-01', '2026-12-01')).resolves.toEqual(
      [],
    );
    expect(warn).toHaveBeenCalledWith('attendance-bridge', expect.any(String));
  });

  it('a slow database answers null at the deadline', async () => {
    db.initialize.mockReturnValue(new Promise(() => {}));
    const bridge = createAttendanceBridge();
    let answer: unknown = 'pending';
    bridge.snapshot().then(value => {
      answer = value;
    });

    await jest.advanceTimersByTimeAsync(ATTENDANCE_BRIDGE_TIMEOUT_MS - 10);
    expect(answer).toBe('pending');
    await jest.advanceTimersByTimeAsync(20);

    expect(answer).toBeNull();
    expect(ATTENDANCE_BRIDGE_TIMEOUT_MS).toBe(1_500);
  });

  it('a slow database gives no marks at the deadline either, and leaves no timer behind', async () => {
    db.initialize.mockReturnValue(new Promise(() => {}));
    const answer = createAttendanceBridge().marks(
      7,
      '2026-12-01',
      '2026-12-01',
    );
    await jest.advanceTimersByTimeAsync(ATTENDANCE_BRIDGE_TIMEOUT_MS + 10);
    await expect(answer).resolves.toEqual([]);

    db.initialize.mockResolvedValue(undefined);
    await createAttendanceBridge().snapshot();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('marks carry kind, Bogotá time and sent, and nothing else', async () => {
    db.getRegistros.mockReturnValue([
      registro({ id: 2, tipo: 'Salida', hora: '17:30:00', enviado: true }),
      registro({ id: 1 }),
    ]);
    const bridge = createAttendanceBridge();

    const marks = await bridge.marks(7, '2026-12-01', '2026-12-01');

    expect(db.getRegistros).toHaveBeenCalledWith({
      persona_id: 7,
      fecha_inicio: '2026-12-01',
      fecha_fin: '2026-12-01',
    });
    expect(marks).toEqual([
      { kind: MarkKind.ENTRADA, at: '2026-12-01T07:05:09-05:00', sent: false },
      { kind: MarkKind.SALIDA, at: '2026-12-01T17:30:00-05:00', sent: true },
    ]);
    for (const mark of marks) {
      expect(Object.keys(mark).sort()).toEqual(['at', 'kind', 'sent']);
    }
  });

  it('marks come oldest first across days', async () => {
    db.getRegistros.mockReturnValue([
      registro({ id: 3, fecha: '2026-12-02', hora: '06:00:00' }),
      registro({
        id: 2,
        fecha: '2026-12-01',
        hora: '17:00:00',
        tipo: 'Salida',
      }),
      registro({ id: 1, fecha: '2026-12-01', hora: '07:00:00' }),
    ]);

    const marks = await createAttendanceBridge().marks(
      7,
      '2026-12-01',
      '2026-12-02',
    );

    expect(marks.map(mark => mark.at)).toEqual([
      '2026-12-01T07:00:00-05:00',
      '2026-12-01T17:00:00-05:00',
      '2026-12-02T06:00:00-05:00',
    ]);
  });

  it('a date that is not YYYY-MM-DD gives no marks and asks the database nothing', async () => {
    const bridge = createAttendanceBridge();

    await expect(bridge.marks(7, "x' OR 1=1", '2026-12-01')).resolves.toEqual(
      [],
    );
    expect(db.getRegistros).not.toHaveBeenCalled();
  });

  it('profiles carry id and name only, never the cédula', async () => {
    const snapshot = await createAttendanceBridge().snapshot();

    expect(snapshot?.profiles).toEqual([
      { personaId: 7, name: 'Ana Torres' },
      { personaId: 9, name: 'Luis Peña' },
    ]);
    expect(snapshot?.currentPersonaId).toBe(7);
    const everything = JSON.stringify(snapshot);
    for (const secret of ['1020304050', '9988776655', 'Residente', 'ana.jpg']) {
      expect(everything).not.toContain(secret);
    }
    expect(Object.keys(snapshot ?? {}).sort()).toEqual([
      'currentPersonaId',
      'profiles',
      'waiting',
    ]);
  });

  it('a registered id with no profile on this phone is skipped', async () => {
    db.getPersonaById.mockImplementation((id: number) =>
      id === 7 ? ANA : null,
    );

    const snapshot = await createAttendanceBridge().snapshot();

    expect(snapshot?.profiles).toEqual([{ personaId: 7, name: 'Ana Torres' }]);
  });

  it('a phone where attendance was never opened answers with an empty snapshot', async () => {
    (getRegisteredIds as jest.Mock).mockResolvedValue([]);
    (getCurrentUser as jest.Mock).mockResolvedValue(null);

    await expect(createAttendanceBridge().snapshot()).resolves.toEqual({
      profiles: [],
      currentPersonaId: null,
      waiting: 0,
    });
  });

  it('waiting counts the unsent marks of every profile', async () => {
    db.getRegistros.mockReturnValue([
      registro({ id: 1, enviado: false }),
      registro({ id: 2, enviado: true }),
      registro({ id: 3, persona_id: 9, enviado: false }),
    ]);

    const snapshot = await createAttendanceBridge().snapshot();

    expect(db.getRegistros).toHaveBeenCalledWith({});
    expect(snapshot?.waiting).toBe(2);
  });

  it('warns without any data of the person', async () => {
    (getRegisteredIds as jest.Mock).mockRejectedValue(
      new Error('JSON roto de Ana Torres 1020304050'),
    );

    await createAttendanceBridge().snapshot();

    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Ana|1020304050/);
  });

  it('sendPending uses the same single-flight publish and does nothing in demo mode', async () => {
    (publishPendingRegistros as jest.Mock).mockResolvedValue({
      published: 2,
      attempted: 3,
      errors: ['una falló'],
    });
    const bridge = createAttendanceBridge();

    await expect(bridge.sendPending()).resolves.toEqual({
      published: 2,
      attempted: 3,
      failed: true,
    });
    expect(publishPendingRegistros).toHaveBeenCalledTimes(1);

    (publishPendingRegistros as jest.Mock).mockResolvedValue({
      published: 1,
      attempted: 1,
      errors: [],
    });
    await expect(bridge.sendPending()).resolves.toEqual({
      published: 1,
      attempted: 1,
      failed: false,
    });

    (isDemoMode as jest.Mock).mockReturnValue(true);
    (publishPendingRegistros as jest.Mock).mockClear();
    await expect(bridge.sendPending()).resolves.toEqual({
      published: 0,
      attempted: 0,
      failed: false,
    });
    expect(publishPendingRegistros).not.toHaveBeenCalled();
  });

  it('a publish that throws is reported as failed, not thrown', async () => {
    (publishPendingRegistros as jest.Mock).mockRejectedValue(new Error('red'));

    await expect(createAttendanceBridge().sendPending()).resolves.toEqual({
      published: 0,
      attempted: 0,
      failed: true,
    });
  });

  it('sendPending opens the database first, so a phone nobody opened yet does not report failed', async () => {
    const order: string[] = [];
    db.initialize.mockImplementation(async () => {
      order.push('initialize');
    });
    (publishPendingRegistros as jest.Mock).mockImplementation(async () => {
      order.push('publish');
      return { published: 1, attempted: 1, errors: [] };
    });

    await expect(createAttendanceBridge().sendPending()).resolves.toEqual({
      published: 1,
      attempted: 1,
      failed: false,
    });
    expect(order).toEqual(['initialize', 'publish']);
  });

  it('sendPending reports failed, without publishing, when the database does not open', async () => {
    db.initialize.mockRejectedValue(new Error('disco lleno'));

    await expect(createAttendanceBridge().sendPending()).resolves.toEqual({
      published: 0,
      attempted: 0,
      failed: true,
    });
    expect(publishPendingRegistros).not.toHaveBeenCalled();
  });

  it('warning texts read as one sentence', async () => {
    db.initialize.mockRejectedValue(new Error('x'));
    await createAttendanceBridge().snapshot();
    db.initialize.mockReturnValue(new Promise(() => {}));
    const slow = createAttendanceBridge().snapshot();
    await jest.advanceTimersByTimeAsync(ATTENDANCE_BRIDGE_TIMEOUT_MS + 10);
    await slow;

    expect(warn.mock.calls.map(call => call[1])).toEqual([
      'snapshot failed',
      'snapshot timed out',
    ]);
  });
});
