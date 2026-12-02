/**
 * @jest-environment node
 */
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import {
  AccountPhase,
  accountPhaseOf,
  WaitingKind,
  waitingKindOf,
} from '../../../src/onsite/account/account-phase';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';
import type { CachedProfile } from '../../../src/onsite/auth/profile-cache';

const BASE: User = {
  id: 'u',
  email: '',
  name: null,
  role: '' as UserRole,
  avatar: null,
  created_at: '2026-12-04T00:00:00.000Z',
  updated_at: '2026-12-04T00:00:00.000Z',
};

function profile(
  user: Partial<User>,
  account?: AccountStatus | null,
): CachedProfile {
  return {
    user: { ...BASE, ...user },
    client: { reportScreen: true, minVersion: null, account: account ?? null },
    savedAt: '2026-12-04T00:00:00.000Z',
  };
}
const signedIn = (p: CachedProfile): AuthState => ({
  status: SessionStatus.SIGNED_IN,
  profile: p,
});
const expired = (p: CachedProfile | null): AuthState => ({
  status: SessionStatus.EXPIRED,
  profile: p,
});

describe('the account of a phone, for the shell', () => {
  it.each([
    [AccountStatus.PENDING, WaitingKind.PENDING],
    [AccountStatus.ACTIVE, WaitingKind.APPROVED],
    [AccountStatus.REJECTED, WaitingKind.REJECTED],
    [AccountStatus.DEACTIVATED, WaitingKind.DEACTIVATED],
  ])(
    'a device account with no role that is «%s» is waiting: %s',
    (account, kind) => {
      const auth = signedIn(profile({}, account));
      expect(waitingKindOf(auth)).toBe(kind);
      expect(accountPhaseOf(auth)).toBe(AccountPhase.WAITING);
    },
  );

  it('a device account that claimed no one (or whose state is unknown) is idle: as if signed out', () => {
    for (const account of [AccountStatus.UNCLAIMED, null]) {
      const auth = signedIn(profile({}, account));
      expect(waitingKindOf(auth)).toBeNull();
      expect(accountPhaseOf(auth)).toBe(AccountPhase.IDLE);
    }
  });

  it('a device account with a role has its home: nothing to wait for', () => {
    const auth = signedIn(
      profile({ role: UserRole.STOREKEEPER }, AccountStatus.ACTIVE),
    );
    expect(waitingKindOf(auth)).toBeNull();
    expect(accountPhaseOf(auth)).toBe(AccountPhase.NONE);
  });

  it('an email session is never waiting, whatever its profile says, and neither is no session', () => {
    const office = signedIn(
      profile({ email: 'ana@example.com', role: UserRole.RESIDENT }),
    );
    expect(accountPhaseOf(office)).toBe(AccountPhase.NONE);
    expect(
      accountPhaseOf(
        signedIn(profile({ email: 'x@y.co' }, AccountStatus.PENDING)),
      ),
    ).toBe(AccountPhase.NONE);
    expect(
      accountPhaseOf({ status: SessionStatus.SIGNED_OUT, profile: null }),
    ).toBe(AccountPhase.NONE);
    expect(
      accountPhaseOf({ status: SessionStatus.RESTORING, profile: null }),
    ).toBe(AccountPhase.NONE);
  });

  it('a device session the server ended says the account is not active here, role or not', () => {
    expect(waitingKindOf(expired(profile({}, AccountStatus.PENDING)))).toBe(
      WaitingKind.DEACTIVATED,
    );
    expect(
      waitingKindOf(
        expired(profile({ role: UserRole.STOREKEEPER }, AccountStatus.ACTIVE)),
      ),
    ).toBe(WaitingKind.DEACTIVATED);
    expect(
      waitingKindOf(
        expired(profile({ email: 'ana@example.com', role: UserRole.RESIDENT })),
      ),
    ).toBeNull();
    expect(waitingKindOf(expired(null))).toBeNull();
  });
});
