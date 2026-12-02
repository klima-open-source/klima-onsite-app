/**
 * @jest-environment node
 */
import path from 'path';
import React from 'react';
import { AppState, Text } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createOnTimeStore } from '../../../src/onsite/on-time/on-time-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';
import { flush, render, rerender, textsOf } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const mockRequest = jest.fn();
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({
    api: { request: (...args: unknown[]) => mockRequest(...args) },
  }),
}));
let mockDb: SqlDb;
const mockOpened = jest.fn();
jest.mock('../../../src/onsite/on-time/on-time-db', () => ({
  openOnTimeStore: () => {
    mockOpened();
    const { createOnTimeStore: create } = jest.requireActual(
      '../../../src/onsite/on-time/on-time-store',
    );
    return create(mockDb);
  },
}));
const mockRegained: Array<() => void> = [];
jest.mock('../../../src/platform/net-state', () => ({
  onConnectivityRegained: (listener: () => void) => {
    mockRegained.push(listener);
    return () => undefined;
  },
}));

import {
  OnTimeProvider,
  useMyOnTime,
} from '../../../src/onsite/on-time/use-my-on-time';
import {
  SignOutProvider,
  useSignOutState,
} from '../../../src/onsite/home/sign-out';

const DECEMBER = { month: '2026-12', onTime: 38, expected: 40 };

function Record(): React.JSX.Element {
  const view = useMyOnTime();
  return (
    <Text>{`registro ${
      view.copy ? `${view.copy.count.onTime}/${view.copy.count.expected}` : '-'
    } ${view.fresh ? 'fresca' : 'guardada'}`}</Text>
  );
}

let signOut: () => Promise<void> = async () => undefined;
function SignOutProbe(): null {
  const state = useSignOutState(async () => undefined);
  signOut = state.run;
  return null;
}

function tree(userId: string | null, children: React.ReactNode) {
  return (
    <SignOutProvider signOut={async () => undefined}>
      <SignOutProbe />
      <OnTimeProvider userId={userId}>{children}</OnTimeProvider>
    </SignOutProvider>
  );
}

function keys(): string[] {
  return mockDb
    .execute('SELECT key FROM onsite_kv ORDER BY key')
    .rows.map(row => String(row.key));
}

const appStates: Array<(state: string) => void> = [];

beforeEach(() => {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  mockDb = db;
  mockOpened.mockClear();
  mockRequest.mockReset();
  mockRegained.length = 0;
  appStates.length = 0;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, handler) => {
      appStates.push(handler as (state: string) => void);
      return { remove: () => undefined };
    });
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('«Reportes a tiempo» for the Klima stack', () => {
  it('nobody asks: nothing is opened, nothing is fetched', async () => {
    render(tree('ana', <Text>nada</Text>));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('nobody to ask for (a role that does not report): nothing, whoever asks', async () => {
    const renderer = render(tree(null, <Record />));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toEqual(['registro - guardada']);
  });

  it('«Mi registro» asks: the server’s count, as her, kept on the phone for her with its date', async () => {
    mockRequest.mockResolvedValue(DECEMBER);
    const renderer = render(tree('ana', <Record />));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/reports/on-time/mine',
      expect.objectContaining({ sentAs: 'ana' }),
    );
    expect(textsOf(renderer)).toEqual(['registro 38/40 fresca']);
    const kept = createOnTimeStore(mockDb).forOwner('ana').copy();
    expect(kept?.count).toEqual(DECEMBER);
    expect(Number.isNaN(Date.parse(kept?.fetchedAt ?? ''))).toBe(false);
  });

  it('without signal: the copy on the phone, with no error — and asked again when the network is back', async () => {
    createOnTimeStore(mockDb)
      .forOwner('ana')
      .saveCopy({ count: DECEMBER, fetchedAt: '2026-12-02T15:20:00.000Z' });
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('ana', <Record />));
    await flush();
    expect(textsOf(renderer)).toEqual(['registro 38/40 guardada']);

    mockRequest.mockResolvedValue({ ...DECEMBER, onTime: 39 });
    await act(async () => {
      mockRegained.forEach(listener => listener());
    });
    await flush();
    expect(textsOf(renderer)).toEqual(['registro 39/40 fresca']);
  });

  it('back in front, it is asked again', async () => {
    mockRequest.mockResolvedValue(DECEMBER);
    render(tree('ana', <Record />));
    await flush();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await act(async () => {
      appStates.forEach(change => change('active'));
    });
    await flush();
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('an answer that is not a count shows nothing new: the copy stays as it was', async () => {
    createOnTimeStore(mockDb)
      .forOwner('ana')
      .saveCopy({ count: DECEMBER, fetchedAt: '2026-12-02T15:20:00.000Z' });
    mockRequest.mockResolvedValue({
      month: '2026-12',
      onTime: 50,
      expected: 40,
    });
    const renderer = render(tree('ana', <Record />));
    await flush();
    expect(textsOf(renderer)).toEqual(['registro 38/40 guardada']);
    expect(createOnTimeStore(mockDb).forOwner('ana').copy()?.count).toEqual(
      DECEMBER,
    );
  });

  it('another person signs in on the phone: the one before’s count goes, never shown to her', async () => {
    createOnTimeStore(mockDb)
      .forOwner('beto')
      .saveCopy({ count: DECEMBER, fetchedAt: '2026-12-02T15:20:00.000Z' });
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('beto', <Record />));
    await flush();
    expect(textsOf(renderer)).toEqual(['registro 38/40 guardada']);

    rerender(renderer, tree('ana', <Record />));
    await flush();
    expect(textsOf(renderer)).toEqual(['registro - guardada']);
    expect(keys()).toEqual([]);
  });

  it('signing out: her count goes', async () => {
    mockRequest.mockResolvedValue(DECEMBER);
    render(tree('ana', <Record />));
    await flush();
    expect(keys()).toEqual(['on_time_copy:ana']);
    await act(async () => {
      await signOut();
    });
    expect(keys()).toEqual([]);
  });
});
