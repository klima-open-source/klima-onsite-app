/**
 * @jest-environment node
 */
import React from 'react';
import { Text } from 'react-native';
import { act } from 'react-test-renderer';
import { UserRole } from '~/types/user';
import { SessionStatus } from '../../src/onsite/auth/auth-service';
import type { AuthState } from '../../src/onsite/auth/auth-service';
import { ClaimantGate } from '../../src/shell/ClaimantGate';
import {
  ATTENDANCE_FOREGROUND_MIN_GAP_MS,
  AttendanceProvider,
  useAttendance,
  useAttendanceHold,
} from '../../src/shell/use-attendance-snapshot';
import { AppState } from 'react-native';
import { flush, render, textsOf } from '../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

// Ana's account (claimed by persona 1) on a phone Beto (persona 2) can hold too.
const mockAuth: AuthState = {
  status: SessionStatus.SIGNED_IN,
  profile: {
    user: {
      id: 'cuenta-ana',
      email: '',
      name: 'Ana',
      role: UserRole.RESIDENT,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
      personId: 'persona-ana',
    },
    client: { reportScreen: true, minVersion: null },
    savedAt: '2026-12-01T12:00:00.000Z',
    claimantPersonaId: 1,
  },
} as AuthState;
jest.mock('../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({ state: mockAuth, signOut: jest.fn() }),
}));

type Snap = {
  profiles: Array<{ personaId: number; name: string }>;
  currentPersonaId: number | null;
  waiting: number;
};
const PROFILES = [
  { personaId: 1, name: 'Ana' },
  { personaId: 2, name: 'Beto' },
];
let mockAnswers: Array<() => Promise<Snap>> = [];
jest.mock('../../src/facial/bridge', () => ({
  ATTENDANCE_BRIDGE_TIMEOUT_MS: 1_500,
  createAttendanceBridge: () => ({
    snapshot: () => (mockAnswers.shift() as () => Promise<Snap>)(),
    marks: jest.fn(),
  }),
}));
jest.mock('../../src/onsite/account/LockedView', () => {
  const { Text: T } = jest.requireActual('react-native');
  const R = jest.requireActual('react');
  return {
    LockedView: (props: { lock: string }) =>
      R.createElement(T, null, `locked:${props.lock}`),
  };
});

const current =
  (personaId: number): (() => Promise<Snap>) =>
  async () => ({
    profiles: PROFILES,
    currentPersonaId: personaId,
    waiting: 0,
  });

let refresh: () => void = () => undefined;
let capture: (held: boolean) => void = () => undefined;
/** How many times the tree was mounted, and the state it holds (a stand-in for the navigation stack and a recording). */
let mounts = 0;
let bump: () => void = () => undefined;
function Probe(): React.JSX.Element {
  refresh = useAttendance().refresh;
  const [taps, setTaps] = React.useState(0);
  bump = () => setTaps(n => n + 1);
  React.useEffect(() => {
    mounts += 1;
  }, []);
  return <Text>{`ANA-HOME ${taps}`}</Text>;
}
function Holder(): null {
  const [held, setHeld] = React.useState(false);
  capture = setHeld;
  useAttendanceHold(held);
  return null;
}

let appState: (state: string) => void = () => undefined;
beforeEach(() => {
  mounts = 0;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, handler) => {
      appState = handler as (state: string) => void;
      return { remove: () => undefined };
    });
});
afterEach(() => jest.restoreAllMocks());

function open() {
  return render(
    <AttendanceProvider>
      <Holder />
      <ClaimantGate onOpenAttendance={jest.fn()}>
        <Probe />
      </ClaimantGate>
    </AttendanceProvider>,
  );
}
const home = (r: ReturnType<typeof render>) =>
  textsOf(r).some(text => text.startsWith('ANA-HOME'));
/** The home is not uncovered: either unmounted, or under an opaque modal cover with its accessibility hidden. */
const covered = (r: ReturnType<typeof render>) =>
  r.root.findAll(n => n.props.accessibilityViewIsModal === true).length > 0 &&
  r.root.findAll(
    n =>
      n.props.importantForAccessibility === 'no-hide-descendants' &&
      n.props.accessibilityElementsHidden === true,
  ).length > 0;

describe('the lock of an account fails closed when attendance is re-read, and never unmounts the tree for it', () => {
  it('Ana holds the phone: her home. Beto marks and the re-read is in flight: covered; it fails: covered, with «Reintentar»; it answers «other»: unmounted', async () => {
    mockAnswers = [current(1)];
    const r = open();
    await flush();
    expect(home(r)).toBe(true);
    expect(covered(r)).toBe(false);

    let fail: (error: Error) => void = () => undefined;
    mockAnswers = [() => new Promise<Snap>((_, reject) => (fail = reject))];
    act(() => refresh());
    expect(covered(r)).toBe(true);

    await act(async () => fail(new Error('the bridge failed')));
    await flush();
    expect(covered(r)).toBe(true);
    expect(textsOf(r)).toContain('locked:unreadable');

    mockAnswers = [current(2)];
    act(() => refresh());
    await flush();
    expect(home(r)).toBe(false);
    expect(textsOf(r)).toContain('locked:other');

    mockAnswers = [current(1)];
    act(() => refresh());
    await flush();
    expect(home(r)).toBe(true);
    expect(covered(r)).toBe(false);
  });

  it('a re-read that is in flight or failed keeps the same tree, with the same state: same navigation as before', async () => {
    mockAnswers = [current(1)];
    const r = open();
    await flush();
    act(() => bump());
    act(() => bump());
    expect(textsOf(r)).toContain('ANA-HOME 2');
    expect(mounts).toBe(1);

    let fail: (error: Error) => void = () => undefined;
    mockAnswers = [() => new Promise<Snap>((_, reject) => (fail = reject))];
    act(() => refresh());
    await act(async () => fail(new Error('x')));
    await flush();
    mockAnswers = [current(1)];
    act(() => refresh());
    await flush();
    expect(covered(r)).toBe(false);
    expect(textsOf(r)).toContain('ANA-HOME 2');
    expect(mounts).toBe(1);
  });

  it('a read that fails tries again by itself, with a longer wait each time, and the person is let back in when it works', async () => {
    jest.useFakeTimers();
    mockAnswers = [current(1)];
    const r = open();
    await flush();
    mockAnswers = [
      async () => {
        throw new Error('one');
      },
      async () => {
        throw new Error('two');
      },
      current(1),
    ];
    act(() => refresh());
    await flush();
    expect(covered(r)).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(2_100);
    });
    await flush();
    expect(covered(r)).toBe(true);
    // The second wait is longer than the first.
    await act(async () => {
      jest.advanceTimersByTime(2_100);
    });
    await flush();
    expect(mockAnswers).toHaveLength(1);
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });
    await flush();
    expect(covered(r)).toBe(false);
    expect(home(r)).toBe(true);
    jest.useRealTimers();
  });

  it('a foreground soon after a read that worked reads nothing; one after the gap does; a capture under way holds a re-read until it ends', async () => {
    const reads: number[] = [];
    const counted = (persona: number) => async () => {
      reads.push(persona);
      return current(persona)();
    };
    jest.useFakeTimers({ now: 1_000_000 });
    mockAnswers = [counted(1)];
    const r = open();
    await flush();
    expect(reads).toHaveLength(1);

    mockAnswers = [counted(1)];
    appState('active');
    await flush();
    expect(reads).toHaveLength(1);

    jest.setSystemTime(1_000_000 + ATTENDANCE_FOREGROUND_MIN_GAP_MS + 1);
    // A recording is under way: the foreground read waits, nothing is covered.
    act(() => capture(true));
    appState('active');
    await flush();
    expect(reads).toHaveLength(1);
    expect(covered(r)).toBe(false);
    expect(home(r)).toBe(true);
    // It ends: the read that waited runs.
    act(() => capture(false));
    await flush();
    expect(reads).toHaveLength(2);
    expect(covered(r)).toBe(false);
    jest.useRealTimers();
  });

  it('a read that answers late and is no longer the newest does not uncover the account', async () => {
    mockAnswers = [current(1)];
    const r = open();
    await flush();
    let late: (snap: Snap) => void = () => undefined;
    mockAnswers = [
      () => new Promise<Snap>(resolve => (late = resolve)),
      current(2),
    ];
    act(() => refresh());
    act(() => refresh());
    await flush();
    expect(textsOf(r)).toContain('locked:other');
    await act(async () =>
      late({ profiles: PROFILES, currentPersonaId: 1, waiting: 0 }),
    );
    await flush();
    expect(home(r)).toBe(false);
  });
});
