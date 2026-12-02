/**
 * @jest-environment node
 *
 * The farm-entry record wired into the app: who it is for, and that a phone
 * without that person creates nothing. Real controller and `onsite.db`
 * (node:sqlite); the session is a stand-in, the position is the Jest mock's
 * (no permission, no reading).
 */
import path from 'path';
import React from 'react';
import { AppState, Text } from 'react-native';
import Geolocation from 'react-native-geolocation-service';
import { act } from 'react-test-renderer';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { captureUnderWay } from '../../../src/onsite/presence/capture-hold';
import { PresenceIntroStep } from '../../../src/onsite/presence/presence-controller';
import { PresenceConsent } from '../../../src/onsite/presence/presence-store';
import { createPresenceStore } from '../../../src/onsite/presence/presence-store';
import {
  PresenceProvider,
  presenceOwner,
  usePresenceHold,
  usePresenceIntro,
} from '../../../src/onsite/presence/usePresence';
import type { PresenceIntro } from '../../../src/onsite/presence/usePresence';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';
import { flush, render, rerender } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

let mockSession: { state: AuthState; api: OnsiteApi; epoch: () => number };
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => mockSession,
}));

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

const mockRequest = jest.fn();
const API: OnsiteApi = {
  request: async (...args) => mockRequest(...args),
  requestRaw: async (...args) => mockRequest(...args),
};

function user(role: UserRole | string, id = 'u1'): User {
  return {
    id,
    email: `${id}@example.com`,
    role: role as UserRole,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function signedIn(role: UserRole | string, id = 'u1'): AuthState {
  return {
    status: SessionStatus.SIGNED_IN,
    profile: {
      user: user(role, id),
      client: { reportScreen: false, minVersion: null },
      savedAt: '2026-12-01T12:00:00.000Z',
    },
  };
}

const SIGNED_OUT: AuthState = { status: SessionStatus.SIGNED_OUT, profile: null };

let seen: PresenceIntro | null = null;
function Probe(): React.JSX.Element {
  seen = usePresenceIntro();
  return <Text>{seen.step}</Text>;
}

function app(state: AuthState) {
  mockSession = { state, api: API, epoch: () => 0 };
  return (
    <PresenceProvider>
      <Probe />
    </PresenceProvider>
  );
}

beforeEach(() => {
  mockOpened.mockClear();
  mockRequest.mockReset();
  mockRequest.mockRejectedValue(new Error('offline'));
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  mockDb = db;
  seen = null;
});

describe('who the record is for', () => {
  it('a signed-in person whose role must accept the terms (the O&M technician today), and nobody else', () => {
    expect(presenceOwner(signedIn(UserRole.OM_TECHNICIAN, 'tec'))).toBe('tec');
    for (const role of [
      UserRole.RESIDENT,
      UserRole.ADMIN,
      UserRole.COORDINATOR,
      UserRole.QUALITY,
      UserRole.REGIONAL_LEADER,
      '',
      'vigilante',
    ]) {
      expect([role, presenceOwner(signedIn(role))]).toEqual([role, null]);
    }
    expect(presenceOwner(SIGNED_OUT)).toBeNull();
    expect(
      presenceOwner({ status: SessionStatus.RESTORING, profile: null }),
    ).toBeNull();
    expect(
      presenceOwner({
        status: SessionStatus.EXPIRED,
        profile: (signedIn(UserRole.OM_TECHNICIAN) as { profile: never }).profile,
      }),
    ).toBeNull();
  });
});

describe('the provider', () => {
  it('a phone without a Klima session opens no onsite.db and asks the server nothing', async () => {
    render(app(SIGNED_OUT));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(seen?.step).toBe(PresenceIntroStep.NONE);
  });

  it('a resident (not yet in the record) gets nothing either', async () => {
    render(app(signedIn(UserRole.RESIDENT)));
    await flush();
    expect(mockOpened).not.toHaveBeenCalled();
    expect(seen?.step).toBe(PresenceIntroStep.NONE);
  });

  it('a build without the background half (the Jest one has no native module) says «mientras usas la app»', async () => {
    render(app(signedIn(UserRole.OM_TECHNICIAN, 'tec')));
    await flush();
    expect(seen?.withAppClosed).toBe(false);
  });

  it('a technician who has not answered is shown «Antes de empezar»; «Ahora no» is kept', async () => {
    const renderer = render(app(signedIn(UserRole.OM_TECHNICIAN, 'tec')));
    await flush();
    expect(seen?.step).toBe(PresenceIntroStep.INTRO);

    act(() => seen?.decline());
    await flush();

    expect(seen?.step).toBe(PresenceIntroStep.NONE);
    expect(createPresenceStore(mockDb as SqlDb).forOwner('tec').consent()).toBe(
      PresenceConsent.DECLINED,
    );

    // Signing out hides it for good; another technician is asked their own.
    rerender(renderer, app(SIGNED_OUT));
    await flush();
    expect(seen?.step).toBe(PresenceIntroStep.NONE);
    rerender(renderer, app(signedIn(UserRole.OM_TECHNICIAN, 'otro')));
    await flush();
    expect(seen?.step).toBe(PresenceIntroStep.INTRO);
  });

  it('«continuar» with the permission denied (the Jest mock) keeps the answer and reads nothing', async () => {
    render(app(signedIn(UserRole.OM_TECHNICIAN, 'tec')));
    await flush();
    await act(async () => {
      await seen?.accept();
    });
    expect(seen?.step).toBe(PresenceIntroStep.NONE);
    const store = createPresenceStore(mockDb as SqlDb).forOwner('tec');
    expect(store.consent()).toBe(PresenceConsent.ACCEPTED);
    expect(store.tracker().lastFixAt).toBeNull();
  });
});

describe('a capture under way on a home (M6 / L1)', () => {
  function Holding(props: { held: boolean }): null {
    usePresenceHold(props.held);
    return null;
  }

  function heldApp(held: boolean) {
    mockSession = {
      state: signedIn(UserRole.OM_TECHNICIAN, 'tec'),
      api: API,
      epoch: () => 0,
    };
    return (
      <PresenceProvider>
        <Probe />
        <Holding held={held} />
      </PresenceProvider>
    );
  }

  // The app on screen (the Jest AppState has no state of its own).
  const appStateWas = Object.getOwnPropertyDescriptor(AppState, 'currentState');
  beforeEach(() => {
    Object.defineProperty(AppState, 'currentState', {
      value: 'active',
      configurable: true,
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    if (appStateWas) {
      Object.defineProperty(AppState, 'currentState', appStateWas);
    }
  });

  it('holds the record: nothing asks the system (on iOS checking is asking) until the capture is over', async () => {
    const asked = jest.spyOn(Geolocation, 'requestAuthorization');
    createPresenceStore(mockDb as SqlDb)
      .forOwner('tec')
      .saveConsent(PresenceConsent.ACCEPTED);

    const renderer = render(heldApp(true));
    await flush();
    expect(asked).not.toHaveBeenCalled();

    rerender(renderer, heldApp(false));
    await flush();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('a transition’s job in this runtime sees the capture too, so its arrival burst waits; let go on unmount', async () => {
    const renderer = render(heldApp(true));
    await flush();
    expect(captureUnderWay()).toBe(true);
    rerender(renderer, heldApp(false));
    expect(captureUnderWay()).toBe(false);
    rerender(renderer, heldApp(true));
    expect(captureUnderWay()).toBe(true);
    act(() => renderer.unmount());
    expect(captureUnderWay()).toBe(false);
  });
});
