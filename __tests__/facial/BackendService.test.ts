import { Platform } from 'react-native';
import { publishPendingRegistros } from '../../src/facial/services/BackendService';
import { databaseService } from '../../src/facial/services/DatabaseService';

jest.mock('../../src/facial/constants/backend', () => ({
  BACKEND: { PUBLISH_ENDPOINT: 'https://example.test/register', PUBLISH_TOKEN: 'test' },
}));
jest.mock('../../src/facial/services/DatabaseService', () => ({
  databaseService: {
    getUnpublishedRegistros: jest.fn(),
    getProyectoById: jest.fn(),
    getPersonaById: jest.fn(),
    updateRegistroFotoPath: jest.fn(),
    markRegistroEnviado: jest.fn(),
  },
}));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/documents',
  exists: jest.fn().mockResolvedValue(true),
  stat: jest.fn().mockResolvedValue({ size: 100 }),
  readFile: jest.fn().mockResolvedValue('/9j/'),
  copyFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
}));

const originalOS = Platform.OS;
const originalFetch = global.fetch;

afterEach(() => {
  Platform.OS = originalOS;
  global.fetch = originalFetch;
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

test.each([
  ['ios', 'Entrada', -1, false, 'in', '-1', 'true'],
  ['ios', 'Salida', -1, false, 'out', '-1', 'true'],
  ['ios', 'Salida', null, false, 'out', undefined, 'true'],
  ['android', 'Entrada', 0, false, 'in', '0', 'true'],
  ['android', 'Salida', 12, true, 'out', '12', 'false'],
] as const)(
  'publishes %s %s with OS and available time signals',
  async (os, tipo, bootCount, autoTimeOff, prefix, expectedBootCount, expectedAutoTime) => {
    Platform.OS = os;
    jest.mocked(databaseService.getUnpublishedRegistros).mockReturnValue([{
      id: 1, persona_id: 2, proyecto_id: 3, tipo,
      fecha: '2026-10-13', hora: '08:00:00',
      elapsed_ms: 1234.5, boot_count: bootCount, auto_time_off: autoTimeOff,
      nombre_snapshot: 'Test', cedula_snapshot: '123',
      latitud: null, longitud: null, enviado: false,
      foto_path: '/documents/registros/photo.jpg', observacion: null,
      lugar_tipo_snapshot: null, lugar_remote_id_snapshot: null,
    }]);
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 201 });
    global.fetch = fetchMock;
    const appendSpy = jest.spyOn(FormData.prototype, 'append');

    expect(await publishPendingRegistros()).toEqual({ published: 1, attempted: 1, errors: [] });
    expect(fetchMock.mock.calls[0][1].body).toBe(appendSpy.mock.instances[0]);
    const fields = Object.fromEntries(appendSpy.mock.calls.map(([name, value]) => [name, value]));
    expect(fields.os_name).toBe(os === 'ios' ? 'iOS' : 'android');
    expect(fields).not.toHaveProperty('operating_system');
    expect(fields[`${prefix}_boot_count`]).toBe(expectedBootCount);
    expect(fields[`${prefix}_auto_time`]).toBe(expectedAutoTime);
    expect(fields[`${prefix}_elapsed_ms`]).toBe('1235');
    const otherPrefix = prefix === 'in' ? 'out' : 'in';
    expect(fields).not.toHaveProperty(`${otherPrefix}_boot_count`);
    expect(fields).not.toHaveProperty(`${otherPrefix}_auto_time`);
    expect(databaseService.markRegistroEnviado).toHaveBeenCalledWith(1);
  }
);
