/**
 * @jest-environment node
 */
import path from 'path';
import React from 'react';
import { Text } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { BlockerStatus, VarianceReason } from '~/features/reports/types';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createRequestsStore } from '../../../src/onsite/notices/requests-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';
import {
  flush,
  render,
  rerender,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const mockRequest = jest.fn();
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({
    api: { request: (...args: unknown[]) => mockRequest(...args) },
  }),
}));
let mockDb: SqlDb;
const mockOpened = jest.fn();
jest.mock('../../../src/onsite/notices/requests-db', () => ({
  openRequestsStore: () => {
    mockOpened();
    const {
      createRequestsStore: create,
    } = jest.requireActual('../../../src/onsite/notices/requests-store');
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
  RequestsProvider,
  useMyRequests,
} from '../../../src/onsite/notices/use-my-requests';
import { SignOutProvider, useSignOutState } from '../../../src/onsite/home/sign-out';

const WIRE = (id: string, status: BlockerStatus) => ({
  id,
  description: `Pedido ${id}`,
  category: VarianceReason.MATERIALS,
  status,
  openedAt: '2026-12-01T12:10:00+00:00',
  closedAt: status === BlockerStatus.CLOSED ? '2026-12-02T15:20:00+00:00' : null,
  closedByName: status === BlockerStatus.CLOSED ? 'Ana Residente' : null,
});

function Home(): React.JSX.Element {
  const view = useMyRequests();
  return (
    <Text>{`casa ${view.copy?.items.length ?? '-'} ${view.changed.length} ${
      view.fresh ? 'fresca' : 'guardada'
    }${view.failed ? ' sin-señal' : ''}`}</Text>
  );
}

function Avisos(): React.JSX.Element {
  const view = useMyRequests({ seeing: true });
  return <Text>{`avisos ${view.copy?.items.length ?? '-'}`}</Text>;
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
      <RequestsProvider userId={userId}>{children}</RequestsProvider>
    </SignOutProvider>
  );
}

function keys(): string[] {
  return mockDb
    .execute('SELECT key FROM onsite_kv ORDER BY key')
    .rows.map(row => String(row.key));
}

beforeEach(() => {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  mockDb = db;
  mockOpened.mockClear();
  mockRequest.mockReset();
  mockRegained.length = 0;
});

describe('«Lo que pediste» for the Klima stack', () => {
  it('nobody asks: nothing is opened, nothing is fetched', async () => {
    render(tree('ana', <Text>nada</Text>));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('nobody to ask for (a role that does not report): nothing, whoever asks', async () => {
    const renderer = render(tree(null, <Home />));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(textsOf(renderer)).toEqual(['casa - 0 guardada']);
  });

  it('the home asks: the server’s answer, kept for her; the first time, nothing counts as new', async () => {
    mockRequest.mockResolvedValue({
      items: [WIRE('b1', BlockerStatus.OPEN), WIRE('b2', BlockerStatus.CLOSED)],
      hasMore: false,
    });
    const renderer = render(tree('ana', <Home />));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/blockers/mine',
      expect.objectContaining({ sentAs: 'ana' }),
    );
    expect(textsOf(renderer)).toEqual(['casa 2 0 fresca']);
    const kept = createRequestsStore(mockDb).forOwner('ana');
    expect(kept.copy()?.items).toHaveLength(2);
    expect(kept.seen()).toEqual({
      b1: BlockerStatus.OPEN,
      b2: BlockerStatus.CLOSED,
    });
  });

  it('a closing after that first look counts, until she opens «Avisos»', async () => {
    mockRequest.mockResolvedValue({
      items: [WIRE('b1', BlockerStatus.OPEN)],
      hasMore: false,
    });
    const renderer = render(tree('ana', <Home />));
    await flush();
    expect(textsOf(renderer)).toEqual(['casa 1 0 fresca']);

    mockRequest.mockResolvedValue({
      items: [WIRE('b1', BlockerStatus.CLOSED)],
      hasMore: false,
    });
    await act(async () => {
      mockRegained.forEach(listener => listener());
    });
    await flush();
    expect(textsOf(renderer)).toEqual(['casa 1 1 fresca']);

    rerender(
      renderer,
      tree(
        'ana',
        <>
          <Home />
          <Avisos />
        </>,
      ),
    );
    await flush();
    expect(textsOf(renderer)).toEqual(['casa 1 0 fresca', 'avisos 1']);
    expect(createRequestsStore(mockDb).forOwner('ana').seen()).toEqual({
      b1: BlockerStatus.CLOSED,
    });
  });

  it('without signal: the copy on the phone, with no error — and asked again when the network is back', async () => {
    const store = createRequestsStore(mockDb).forOwner('ana');
    store.saveCopy({
      items: [
        {
          id: 'b2',
          description: 'Pedido b2',
          category: VarianceReason.MATERIALS,
          status: BlockerStatus.OPEN,
          openedAt: '2026-12-01T12:10:00.000Z',
          closedAt: null,
          closedByName: null,
        },
      ],
      fetchedAt: '2026-12-02T15:20:00.000Z',
    });
    store.saveSeen({ b2: BlockerStatus.OPEN });
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('ana', <Home />));
    await flush();
    expect(textsOf(renderer)).toEqual(['casa 1 0 guardada sin-señal']);

    mockRequest.mockResolvedValue({
      items: [WIRE('b2', BlockerStatus.CLOSED)],
      hasMore: false,
    });
    await act(async () => {
      mockRegained.forEach(listener => listener());
    });
    await flush();
    expect(textsOf(renderer)).toEqual(['casa 1 1 fresca']);
  });

  it('a copy kept from before anything was seen sets the baseline too: nothing new', async () => {
    createRequestsStore(mockDb)
      .forOwner('ana')
      .saveCopy({
        items: [
          {
            id: 'b2',
            description: 'Pedido b2',
            category: VarianceReason.MATERIALS,
            status: BlockerStatus.CLOSED,
            openedAt: '2026-12-01T12:10:00.000Z',
            closedAt: '2026-12-02T15:20:00.000Z',
            closedByName: 'Ana Residente',
          },
        ],
        fetchedAt: '2026-12-02T15:20:00.000Z',
      });
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('ana', <Home />));
    await flush();
    expect(textsOf(renderer)).toEqual(['casa 1 0 guardada sin-señal']);
  });

  it('another person signs in on the phone: the one before’s copy goes, never shown to her', async () => {
    createRequestsStore(mockDb)
      .forOwner('beto')
      .saveCopy({ items: [], fetchedAt: '2026-12-02T15:20:00.000Z' });
    mockRequest.mockResolvedValue({ items: [], hasMore: false });
    render(tree('ana', <Home />));
    await flush();
    expect(keys()).toEqual(['requests_copy:ana', 'requests_seen:ana']);
  });

  it('signing out: her copy and what she saw go', async () => {
    mockRequest.mockResolvedValue({
      items: [WIRE('b2', BlockerStatus.CLOSED)],
      hasMore: false,
    });
    render(tree('ana', <Avisos />));
    await flush();
    expect(keys()).toEqual(['requests_copy:ana', 'requests_seen:ana']);
    await act(async () => {
      await signOut();
    });
    expect(keys()).toEqual([]);
  });
});
