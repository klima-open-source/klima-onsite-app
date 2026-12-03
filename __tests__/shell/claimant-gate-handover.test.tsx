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
  AttendanceProvider,
  useAttendance,
} from '../../src/shell/use-attendance-snapshot';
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
function Probe(): React.JSX.Element {
  refresh = useAttendance().refresh;
  return <Text>ANA-HOME</Text>;
}

function open() {
  return render(
    <AttendanceProvider>
      <ClaimantGate onOpenAttendance={jest.fn()}>
        <Probe />
      </ClaimantGate>
    </AttendanceProvider>,
  );
}

describe('the lock of an account fails closed when attendance is re-read', () => {
  it('Ana holds the phone: her home. Beto marks and the re-read is in flight: nothing of Ana’s; it fails: still nothing; it answers: «other»', async () => {
    mockAnswers = [current(1)];
    const r = open();
    await flush();
    expect(textsOf(r)).toContain('ANA-HOME');

    // The re-read after Beto marked: in flight.
    let fail: (error: Error) => void = () => undefined;
    mockAnswers = [() => new Promise<Snap>((_, reject) => (fail = reject))];
    act(() => refresh());
    expect(textsOf(r)).not.toContain('ANA-HOME');

    // It fails (the bridge mockAnswers nothing usable): the old answer must not open the account again.
    await act(async () => fail(new Error('the bridge failed')));
    await flush();
    expect(textsOf(r)).not.toContain('ANA-HOME');
    expect(textsOf(r)).toContain('locked:unreadable');

    // A read that succeeds says who holds it: Beto, so it is Ana's, not his.
    mockAnswers = [current(2)];
    act(() => refresh());
    await flush();
    expect(textsOf(r)).not.toContain('ANA-HOME');
    expect(textsOf(r)).toContain('locked:other');

    // And Ana back: open again.
    mockAnswers = [current(1)];
    act(() => refresh());
    await flush();
    expect(textsOf(r)).toContain('ANA-HOME');
  });

  it('a read that answers late and is no longer the newest does not open the account', async () => {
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
    expect(textsOf(r)).not.toContain('ANA-HOME');
  });
});
