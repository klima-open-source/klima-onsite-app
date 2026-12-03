/**
 * @jest-environment node
 */
import path from 'path';
import React from 'react';
import { AppState, Text } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { MilestoneStatus } from '~/features/schedule/types';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { createScheduleStore } from '../../../src/onsite/schedule/schedule-store';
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
jest.mock('../../../src/onsite/schedule/schedule-db', () => ({
  openScheduleStore: () => {
    mockOpened();
    const { createScheduleStore: create } = jest.requireActual(
      '../../../src/onsite/schedule/schedule-store',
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
  ScheduleProvider,
  useMySchedule,
} from '../../../src/onsite/schedule/use-my-schedule';
import {
  SignOutProvider,
  useSignOutState,
} from '../../../src/onsite/home/sign-out';

const OBRA = 'p1';
const answer = (progress = 61.5, projectId = OBRA) => ({
  projectId,
  progress,
  syncedAt: '2026-12-02T15:00:00.000Z',
  milestones: [
    {
      name: 'Cableado',
      progress: 25,
      expected: 50,
      delta: -25,
      status: MilestoneStatus.BEHIND,
      plannedEnd: null,
      projectedEnd: null,
      delayed: false,
    },
  ],
  activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
  plannedOperationDate: null,
  supplies: [],
});

function Probe(): React.JSX.Element {
  const view = useMySchedule();
  return (
    <Text>{`obra ${view.enabled ? 'si' : 'no'} ${
      view.copy ? view.copy.schedule.progress : '-'
    } ${view.fresh ? 'fresca' : 'guardada'} ${
      view.settled ? 'lista' : 'espera'
    }`}</Text>
  );
}

let signOut: () => Promise<void> = async () => undefined;
function SignOutProbe(): null {
  const state = useSignOutState(async () => undefined);
  signOut = state.run;
  return null;
}

function tree(
  userId: string | null,
  projectId: string | null,
  children: React.ReactNode,
) {
  return (
    <SignOutProvider signOut={async () => undefined}>
      <SignOutProbe />
      <ScheduleProvider userId={userId} projectId={projectId}>
        {children}
      </ScheduleProvider>
    </SignOutProvider>
  );
}

function keys(): string[] {
  return mockDb
    .execute('SELECT key FROM onsite_kv ORDER BY key')
    .rows.map(row => String(row.key));
}

function saved(owner: string, progress = 50, projectId = OBRA) {
  createScheduleStore(mockDb)
    .forOwner(owner)
    .saveCopy({
      schedule: answer(progress, projectId),
      fetchedAt: '2026-12-02T15:20:00.000Z',
    });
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

describe('«Cómo va la obra» for the Klima stack', () => {
  it('nobody asks: nothing is opened, nothing is fetched', async () => {
    render(tree('persona-ana', OBRA, <Text>nada</Text>));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a person without an obra (or without an owner): nothing at all, whoever asks', async () => {
    const noObra = render(tree('persona-ana', null, <Probe />));
    await flush();
    expect(textsOf(noObra)).toEqual(['obra no - guardada lista']);
    const noOwner = render(tree(null, OBRA, <Probe />));
    await flush();
    expect(textsOf(noOwner)).toEqual(['obra no - guardada lista']);
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('asks for her obra as her owner key — never as the account — and keeps the answer for her', async () => {
    mockRequest.mockResolvedValue(answer());
    const renderer = render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/api/projects/p1/schedule',
      expect.objectContaining({ sentAs: 'persona-ana' }),
    );
    expect(textsOf(renderer)).toEqual(['obra si 61.5 fresca lista']);
    expect(keys()).toEqual(['schedule_copy:persona-ana']);
  });

  it('is waiting until the first answer comes, and quiet about a failure with nothing kept', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mockRequest.mockReturnValue(new Promise(resolve => (finish = resolve)));
    const renderer = render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si - guardada espera']);
    await act(async () => finish(answer()));
    expect(textsOf(renderer)).toEqual(['obra si 61.5 fresca lista']);

    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const other = render(tree('persona-beto', 'p9', <Probe />));
    await flush();
    expect(textsOf(other)).toEqual(['obra si - guardada lista']);
  });

  it('without signal: the copy on the phone, with no error — and asked again when the network is back', async () => {
    saved('persona-ana');
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si 50 guardada lista']);

    mockRequest.mockResolvedValue(answer(70));
    await act(async () => {
      mockRegained.forEach(listener => listener());
    });
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si 70 fresca lista']);
  });

  it('back in front, it is asked again', async () => {
    mockRequest.mockResolvedValue(answer());
    render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await act(async () => {
      appStates.forEach(change => change('active'));
    });
    await flush();
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('the schedule of another obra is not hers: refused, and the copy stays as it was', async () => {
    saved('persona-ana');
    mockRequest.mockResolvedValue(answer(99, 'otra-obra'));
    const renderer = render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si 50 guardada lista']);
    expect(
      createScheduleStore(mockDb).forOwner('persona-ana').copy()?.schedule
        .progress,
    ).toBe(50);
  });

  it('a copy of an obra she no longer has is never shown for the new one', async () => {
    saved('persona-ana', 50, 'obra-anterior');
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si - guardada lista']);
  });

  it('another person signs in on the phone: the one before’s schedule goes, never shown to her', async () => {
    saved('persona-beto');
    mockRequest.mockRejectedValue(new AppError('NETWORK', 'Sin conexión.'));
    const renderer = render(tree('persona-beto', OBRA, <Probe />));
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si 50 guardada lista']);

    rerender(renderer, tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(textsOf(renderer)).toEqual(['obra si - guardada lista']);
    expect(keys()).toEqual([]);
  });

  it('signing out: her schedule goes', async () => {
    mockRequest.mockResolvedValue(answer());
    render(tree('persona-ana', OBRA, <Probe />));
    await flush();
    expect(keys()).toEqual(['schedule_copy:persona-ana']);
    await act(async () => {
      await signOut();
    });
    expect(keys()).toEqual([]);
  });
});
