/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { readLinkIdentity } from '../../src/shell/attendance-identity';

const mockInitialize = jest.fn();
const mockPersona = jest.fn();
const mockRegistros = jest.fn();
const mockIds = jest.fn();
const mockCurrent = jest.fn();
const mockDemo = jest.fn();
const mockWrites = jest.fn();
jest.mock('../../src/facial/services/DatabaseService', () => ({
  databaseService: {
    initialize: () => mockInitialize(),
    getPersonaById: (id: number) => mockPersona(id),
    getRegistros: (filters: unknown) => mockRegistros(filters),
    insertPersona: (...args: unknown[]) => mockWrites('insertPersona', args),
    updatePersona: (...args: unknown[]) => mockWrites('updatePersona', args),
  },
}));
jest.mock('../../src/facial/services/SessionService', () => ({
  getRegisteredIds: () => mockIds(),
  getCurrentUser: () => mockCurrent(),
  isDemoMode: () => mockDemo(),
}));

const TODAY = '2026-12-04';
const PERSONA = { id: 7, nombre: 'Juan Pérez', cedula: '1.234.567.890' };

beforeEach(() => {
  jest.resetAllMocks();
  mockIds.mockResolvedValue([7]);
  mockCurrent.mockResolvedValue(7);
  mockDemo.mockReturnValue(false);
  mockInitialize.mockResolvedValue(undefined);
  mockPersona.mockReturnValue(PERSONA);
  mockRegistros.mockReturnValue([{ id: 1 }]);
});

describe('readLinkIdentity', () => {
  it('returns the current profile’s name and cédula, and whether its face unlocked it today', async () => {
    await expect(readLinkIdentity(TODAY)).resolves.toEqual({
      personaId: 7,
      name: 'Juan Pérez',
      cedula: '1.234.567.890',
      markedToday: true,
    });
    expect(mockPersona).toHaveBeenCalledWith(7);
    expect(mockRegistros).toHaveBeenCalledWith({
      persona_id: 7,
      fecha_inicio: TODAY,
      fecha_fin: TODAY,
    });
  });

  it('answers markedToday false without a mark of today', async () => {
    mockRegistros.mockReturnValue([]);
    await expect(readLinkIdentity(TODAY)).resolves.toMatchObject({
      markedToday: false,
    });
  });

  it('on a phone with no profile it opens nothing: zentrack.db is never created for it', async () => {
    mockIds.mockResolvedValue([]);
    mockCurrent.mockResolvedValue(null);
    await expect(readLinkIdentity(TODAY)).resolves.toBeNull();
    expect(mockInitialize).not.toHaveBeenCalled();
    expect(mockPersona).not.toHaveBeenCalled();
  });

  it('a current profile that is not among the registered ones is not read', async () => {
    mockIds.mockResolvedValue([3]);
    await expect(readLinkIdentity(TODAY)).resolves.toBeNull();
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('the demo profile is never linked', async () => {
    mockDemo.mockReturnValue(true);
    await expect(readLinkIdentity(TODAY)).resolves.toBeNull();
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('a profile that is gone, a database that fails and one that never answers all read as none', async () => {
    mockPersona.mockReturnValue(null);
    await expect(readLinkIdentity(TODAY)).resolves.toBeNull();
    mockPersona.mockReturnValue(PERSONA);
    mockInitialize.mockRejectedValue(new Error('no abre'));
    await expect(readLinkIdentity(TODAY)).resolves.toBeNull();
    jest.useFakeTimers();
    mockInitialize.mockReturnValue(new Promise(() => undefined));
    const pending = readLinkIdentity(TODAY);
    await jest.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBeNull();
    jest.useRealTimers();
  });

  it('writes nothing to the attendance database', async () => {
    await readLinkIdentity(TODAY);
    expect(mockWrites).not.toHaveBeenCalled();
  });

  it('never names the cédula in a console or a logger', () => {
    const source = fs.readFileSync(
      path.resolve(
        __dirname,
        '..',
        '..',
        'src',
        'shell',
        'attendance-identity.ts',
      ),
      'utf8',
    );
    expect(source).not.toMatch(/console\./);
    expect(source).not.toMatch(/logger/);
  });
});
