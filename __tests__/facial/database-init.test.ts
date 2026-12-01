/**
 * @jest-environment node
 */
const mockOpen = jest.fn();

jest.mock('@op-engineering/op-sqlite', () => ({
  open: (...args: unknown[]) => mockOpen(...args),
}));

interface FakeDb {
  executeSync: jest.Mock;
  close: jest.Mock;
}

/** A database that reports a current schema version, and fails once on the statement chosen. */
function fakeDb(
  failOn?: (sql: string) => boolean,
  closeThrows = false,
): FakeDb {
  let failed = false;
  return {
    close: jest.fn(() => {
      if (closeThrows) throw new Error('no cierra');
    }),
    executeSync: jest.fn((sql: string) => {
      if (failOn && !failed && failOn(sql)) {
        failed = true;
        throw new Error('disco lleno');
      }
      if (sql === 'PRAGMA user_version')
        return { rows: [{ user_version: 17 }] };
      if (sql.startsWith('SELECT COUNT(*)')) return { rows: [{ count: 1 }] };
      return { rows: [] };
    }),
  };
}

function freshService() {
  let service!: typeof import('../../src/facial/services/DatabaseService');
  jest.isolateModules(() => {
    service = require('../../src/facial/services/DatabaseService');
  });
  return service.databaseService;
}

beforeEach(() => mockOpen.mockReset());

describe('DatabaseService.initialize', () => {
  it('a failure while creating tables closes the handle, and the next call runs everything again', async () => {
    const first = fakeDb(sql =>
      sql.startsWith('CREATE TABLE IF NOT EXISTS proyectos'),
    );
    const second = fakeDb();
    mockOpen.mockReturnValueOnce(first).mockReturnValueOnce(second);
    const service = freshService();

    await expect(service.initialize()).rejects.toThrow('disco lleno');
    expect(first.close).toHaveBeenCalledTimes(1);

    await expect(service.initialize()).resolves.toBeUndefined();
    expect(mockOpen).toHaveBeenCalledTimes(2);
    expect(second.executeSync.mock.calls.map(c => c[0])).toContain(
      'PRAGMA journal_mode=WAL',
    );
    expect(() => service.getAllPersonas()).not.toThrow();
  });

  it('a failure in a migration is retried the same way', async () => {
    const first = fakeDb(sql => sql === 'PRAGMA user_version');
    const second = fakeDb();
    mockOpen.mockReturnValueOnce(first).mockReturnValueOnce(second);
    const service = freshService();

    await expect(service.initialize()).rejects.toThrow('disco lleno');
    await service.initialize();

    expect(second.executeSync.mock.calls.map(c => c[0])).toContain(
      'PRAGMA user_version',
    );
  });

  it('a handle that will not close does not hide the original error nor block the retry', async () => {
    const first = fakeDb(sql => sql.startsWith('PRAGMA journal_mode'), true);
    mockOpen.mockReturnValueOnce(first).mockReturnValueOnce(fakeDb());
    const service = freshService();

    await expect(service.initialize()).rejects.toThrow('disco lleno');
    await expect(service.initialize()).resolves.toBeUndefined();
  });

  it('after a success it does not open again', async () => {
    mockOpen.mockReturnValue(fakeDb());
    const service = freshService();

    await service.initialize();
    await service.initialize();

    expect(mockOpen).toHaveBeenCalledTimes(1);
  });
});
