/**
 * @jest-environment node
 *
 * The outbox wired into the app: the provider's triggers over the real
 * controller, runner, gateway, client and `onsite.db` (node:sqlite). Only the
 * session, the attendance bridge and the platform's events are stand-ins.
 */
import React, { StrictMode } from 'react';
import { AppState, Text } from 'react-native';
import type { AppStateStatus } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import type {
  ReactTestRenderer,
  TestRendererOptions,
} from 'react-test-renderer';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { CachedProfile } from '../../../src/onsite/auth/profile-cache';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import { createOnsiteApi } from '../../../src/onsite/net/api';
import type { OutboxView } from '../../../src/onsite/outbox/useOutbox';
import {
  OutboxProvider,
  useOutbox,
} from '../../../src/onsite/outbox/useOutbox';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import {
  fakeKlimaServer,
  fakeSession,
  KLIMA_URL,
  Step,
} from '../../../test-support/klima-server';
import type {
  FakeSession,
  KlimaServer,
} from '../../../test-support/klima-server';
import { entry, OWNER } from '../../../test-support/outbox-rules';
import { render, rerender } from '../../../test-support/screen';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';
import { UserRole } from '~/types/user';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

// --- the session: what `useSession` gives the provider -----------------------
let mockSession: { state: AuthState; api: OnsiteApi; epoch: () => number };
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => mockSession,
}));

// --- onsite.db: the phone's database file, counted when opened ----------------
let mockDb: SqlDb | null = null;
const mockOpened = jest.fn();
jest.mock('../../../src/onsite/outbox/db', () => ({
  ...jest.requireActual('../../../src/onsite/outbox/db'),
  openOnsiteDb: () => {
    mockOpened();
    if (!mockDb) throw new Error('no database for this test');
    return mockDb;
  },
}));

// --- attendance: only its publish door ---------------------------------------
const mockSendPending = jest.fn(async () => ({
  published: 0,
  attempted: 0,
  failed: false,
}));
jest.mock('../../../src/facial/bridge', () => ({
  createAttendanceBridge: () => ({ sendPending: mockSendPending }),
}));

// --- the platform: the app is on screen; its changes are told by the test -----
const appStateHandlers: Array<(state: AppStateStatus) => void> = [];
interface NetInfoFake {
  __setConnected(value: boolean | null): void;
  __reset(): void;
}
// The instance the app's code imports (root mock): `jest.requireMock` would give another.
const netInfo: NetInfoFake = require('@react-native-community/netinfo');

function profile(
  id: string,
  client: CachedProfile['client'] = { reportScreen: true, minVersion: null },
): CachedProfile {
  return {
    user: {
      id,
      email: `${id}@klima.test`,
      role: UserRole.RESIDENT,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    },
    client,
    savedAt: '2026-12-01T12:00:00.000Z',
  };
}

const signedIn = (p: CachedProfile): AuthState => ({
  status: SessionStatus.SIGNED_IN,
  profile: p,
});
const SIGNED_OUT: AuthState = {
  status: SessionStatus.SIGNED_OUT,
  profile: null,
};

let seen: OutboxView | null = null;
function Probe(): React.JSX.Element {
  seen = useOutbox();
  return <Text>{seen.snapshot.pendingMine}</Text>;
}

interface World {
  phone: Phone;
  server: KlimaServer;
  session: FakeSession;
}

async function world(
  state: (session: FakeSession) => AuthState,
  person: string | null = OWNER,
): Promise<World> {
  const phone = newPhone();
  await phone.store.save(entry('r1', '2026-12-01T12:00:00.000Z'));
  mockDb = phone.db;
  const server = fakeKlimaServer();
  const session = fakeSession(person);
  mockSession = {
    state: state(session),
    api: createOnsiteApi({
      baseUrl: KLIMA_URL,
      tokens: session.tokens,
      fetchImpl: server.fetch,
    }),
    epoch: session.tokens.epoch,
  };
  return { phone, server, session };
}

/** Lets the runs, the database and the network fakes settle. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 30; i += 1) {
      await new Promise(resolve => setImmediate(resolve));
    }
  });
}

const submits = (server: KlimaServer) =>
  server.calls.filter(call => call.step === Step.SUBMIT).length;

const original = Object.getOwnPropertyDescriptor(AppState, 'currentState');

beforeEach(() => {
  seen = null;
  mockDb = null;
  netInfo.__reset();
  appStateHandlers.length = 0;
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
    writable: true,
  });
  jest.mocked(AppState.addEventListener).mockImplementation((_, handler) => {
    appStateHandlers.push(handler);
    return {
      remove: jest.fn(() => {
        const at = appStateHandlers.indexOf(handler);
        if (at >= 0) appStateHandlers.splice(at, 1);
      }),
    };
  });
});

afterEach(() => {
  if (original) Object.defineProperty(AppState, 'currentState', original);
  jest.clearAllMocks();
});

describe('OutboxProvider', () => {
  it('the app starting with a session sends what is waiting, and then asks attendance to publish', async () => {
    const { server, phone } = await world(() => signedIn(profile(OWNER)));

    render(
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    await settle();

    expect(submits(server)).toBe(1);
    expect((await phone.store.list())[0].stage).toBe('enviado');
    expect(mockSendPending).toHaveBeenCalledTimes(1);
  });

  it('without a session nothing is opened, sent or published', async () => {
    const { server } = await world(() => SIGNED_OUT, null);

    render(
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    await settle();

    expect(mockOpened).not.toHaveBeenCalled();
    expect(server.calls).toEqual([]);
    expect(mockSendPending).not.toHaveBeenCalled();
    expect(seen?.snapshot).toEqual({
      pendingMine: 0,
      othersWaiting: 0,
      countsKnown: false,
      sendingNow: false,
      lastError: null,
    });
  });

  it('an outdated app still sends its outbox', async () => {
    const { server } = await world(() =>
      signedIn(profile(OWNER, { reportScreen: false, minVersion: '99.0.0' })),
    );

    render(
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    await settle();

    expect(submits(server)).toBe(1);
  });

  it('a sign-in (or a restore that finishes) sends; a sign-out clears the screen at once', async () => {
    const { server, session } = await world(() => SIGNED_OUT, null);
    const tree = render(
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    await settle();
    expect(server.calls).toEqual([]);
    server.always(Step.SUBMIT, async () => new Response(null, { status: 503 }));

    session.signIn(OWNER);
    mockSession = { ...mockSession, state: signedIn(profile(OWNER)) };
    rerender(
      tree,
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    await settle();
    expect(submits(server)).toBe(1);
    expect(seen?.snapshot).toMatchObject({
      pendingMine: 1,
      lastError: { kind: 'retry_later' },
    });

    session.signOut();
    mockSession = { ...mockSession, state: SIGNED_OUT };
    rerender(
      tree,
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    expect(seen?.snapshot).toEqual({
      pendingMine: 0,
      othersWaiting: 0,
      countsKnown: false,
      sendingNow: false,
      lastError: null,
    });
  });

  it('coming to the front and the network coming back send; the screens can ask too', async () => {
    const { server, phone } = await world(() => signedIn(profile(OWNER)));
    server.always(Step.SUBMIT, async () => new Response(null, { status: 503 }));
    render(
      <OutboxProvider>
        <Probe />
      </OutboxProvider>,
    );
    await settle();
    expect(submits(server)).toBe(1);
    expect(seen?.snapshot.pendingMine).toBe(1);

    act(() => appStateHandlers.forEach(handler => handler('active')));
    await settle();
    expect(submits(server)).toBe(2);

    act(() => {
      netInfo.__setConnected(false);
      netInfo.__setConnected(true);
    });
    await settle();
    expect(submits(server)).toBe(3);

    await act(async () => {
      await seen?.sendNow();
    });
    expect(submits(server)).toBe(4);

    await phone.store.save(entry('r2', '2026-12-01T13:00:00.000Z'));
    await act(async () => {
      await seen?.afterCapture();
    });
    expect(seen?.snapshot.pendingMine).toBe(2);
    expect(submits(server)).toBe(5);

    act(() => appStateHandlers.forEach(handler => handler('background')));
  });

  it('under StrictMode on a concurrent root (a rehearsed unmount, as Fast Refresh does) the outbox keeps working', async () => {
    const { server, phone } = await world(() => signedIn(profile(OWNER)));
    server.always(Step.SUBMIT, async () => new Response(null, { status: 503 }));
    const options: Partial<TestRendererOptions> & {
      unstable_isConcurrent: boolean;
    } = { unstable_isConcurrent: true };
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(
        <StrictMode>
          <OutboxProvider>
            <Probe />
          </OutboxProvider>
        </StrictMode>,
        options,
      );
    });
    await settle();
    // The start pass ran (the rehearsal may start it twice: they coalesce or follow).
    const started = submits(server);
    expect(started).toBeGreaterThanOrEqual(1);
    expect(seen?.snapshot.pendingMine).toBe(1);

    act(() => appStateHandlers.forEach(handler => handler('active')));
    await settle();
    expect(submits(server)).toBe(started + 1);

    await act(async () => {
      await seen?.sendNow();
    });
    expect(submits(server)).toBe(started + 2);

    // The counts stay live: a capture shows on screen.
    await phone.store.save(entry('r2', '2026-12-01T13:00:00.000Z'));
    await act(async () => {
      await seen?.afterCapture();
    });
    await settle();
    expect(seen?.snapshot.pendingMine).toBe(2);
    expect(submits(server)).toBe(started + 3);

    await act(async () => {
      tree.unmount();
    });
  });
});
