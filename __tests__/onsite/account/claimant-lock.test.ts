/**
 * @jest-environment node
 */
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import {
  ClaimantLock,
  claimantLockOf,
} from '../../../src/onsite/account/claimant-lock';
import type { ProfilesOnPhone } from '../../../src/onsite/account/claimant-lock';
import { SessionStatus } from '../../../src/onsite/auth/auth-service';
import type { AuthState } from '../../../src/onsite/auth/auth-service';

const BASE: User = {
  id: 'd1',
  email: '',
  name: null,
  role: '' as UserRole,
  avatar: null,
  created_at: '2026-12-04T00:00:00.000Z',
  updated_at: '2026-12-04T00:00:00.000Z',
};
const ANA = { personaId: 1, name: 'Ana Gómez' };
const LUIS = { personaId: 2, name: 'Luis Rojas' };

function device(
  claimant: number | undefined,
  status = SessionStatus.SIGNED_IN,
  role: UserRole | '' = '',
  account = AccountStatus.ACTIVE,
): AuthState {
  return {
    status,
    profile: {
      user: { ...BASE, role: role as UserRole },
      client: {
        reportScreen: true,
        minVersion: null,
        account,
      },
      savedAt: '2026-12-04T00:00:00.000Z',
      ...(claimant === undefined ? {} : { claimantPersonaId: claimant }),
    },
  } as AuthState;
}
const phone = (
  current: number | null,
  ...profiles: (typeof ANA)[]
): ProfilesOnPhone => ({
  profiles,
  currentPersonaId: current,
});
const lock = (
  auth: AuthState,
  snapshot: ProfilesOnPhone | null,
  settled = true,
) => claimantLockOf({ auth, settled, snapshot });

describe('whose account it is', () => {
  it('opens for the profile that claimed it', () => {
    expect(lock(device(1), phone(1, ANA, LUIS)).lock).toBe(ClaimantLock.OPEN);
  });

  it('locks for another current profile, naming the owner', () => {
    expect(lock(device(1), phone(2, ANA, LUIS))).toEqual({
      lock: ClaimantLock.OTHER,
      ownerName: 'Ana Gómez',
    });
    expect(lock(device(1), phone(null, ANA, LUIS)).lock).toBe(
      ClaimantLock.OTHER,
    );
  });

  it('fails closed when attendance cannot be read, and waits (draws nothing) until the first read is in', () => {
    expect(lock(device(1), null).lock).toBe(ClaimantLock.UNREADABLE);
    expect(lock(device(1), null, false).lock).toBe(ClaimantLock.CHECKING);
    expect(lock(device(1), phone(1, ANA), false).lock).toBe(
      ClaimantLock.CHECKING,
    );
  });

  it('says the owner is gone when her profile is no longer on the phone', () => {
    expect(lock(device(1), phone(2, LUIS)).lock).toBe(ClaimantLock.GONE);
    expect(lock(device(1), phone(null)).lock).toBe(ClaimantLock.GONE);
  });

  it('binds an approved account with a role too, and an account the server ended', () => {
    expect(
      lock(
        device(1, SessionStatus.SIGNED_IN, UserRole.STOREKEEPER),
        phone(2, ANA, LUIS),
      ).lock,
    ).toBe(ClaimantLock.OTHER);
    expect(
      lock(device(1, SessionStatus.EXPIRED), phone(2, ANA, LUIS)).lock,
    ).toBe(ClaimantLock.OTHER);
  });

  it('shuts an account nobody can be the owner of, for everyone: past «sin reclamar» (or with a role) but no claimant saved', () => {
    for (const account of [AccountStatus.ACTIVE, AccountStatus.DEACTIVATED]) {
      const auth = device(undefined) as {
        profile: { client: { account: AccountStatus } };
      };
      auth.profile.client.account = account;
      for (const current of [1, 2, null]) {
        expect(
          lock(auth as unknown as AuthState, phone(current, ANA, LUIS), true)
            .lock,
        ).toBe(ClaimantLock.UNBOUND);
      }
      // It does not wait for attendance to be read, and does not need it.
      expect(lock(auth as unknown as AuthState, null, false).lock).toBe(
        ClaimantLock.UNBOUND,
      );
    }
    expect(
      lock(
        device(undefined, SessionStatus.SIGNED_IN, UserRole.STOREKEEPER),
        phone(1, ANA),
      ).lock,
    ).toBe(ClaimantLock.UNBOUND);
  });

  it('binds nothing that has no owner: an account that claimed no one, no session, and the office’s email sessions', () => {
    const idle = () =>
      device(undefined, SessionStatus.SIGNED_IN, '', AccountStatus.UNCLAIMED);
    expect(lock(idle(), phone(2, ANA, LUIS)).lock).toBe(ClaimantLock.OPEN);
    expect(lock(idle(), null).lock).toBe(ClaimantLock.OPEN);
    expect(
      lock({ status: SessionStatus.SIGNED_OUT, profile: null }, null).lock,
    ).toBe(ClaimantLock.OPEN);
    expect(
      lock({ status: SessionStatus.RESTORING, profile: null }, null).lock,
    ).toBe(ClaimantLock.OPEN);
    const office = device(1) as {
      status: SessionStatus.SIGNED_IN;
      profile: { user: User };
    };
    office.profile.user = {
      ...BASE,
      email: 'ana@example.com',
      role: UserRole.RESIDENT,
    };
    expect(lock(office as AuthState, phone(2, ANA, LUIS)).lock).toBe(
      ClaimantLock.OPEN,
    );
    expect(lock(office as AuthState, null).lock).toBe(ClaimantLock.OPEN);
  });
});

describe('a re-read of attendance never opens an account on the answer before it', () => {
  const auth = device(1);
  const ana = phone(1, ANA, LUIS);
  const of = (read: 'reading' | 'ok' | 'failed') =>
    claimantLockOf({ auth, settled: true, snapshot: ana, read }).lock;

  it('opens only when the last read succeeded; while one is in flight it is checking, after a failed one it is unreadable', () => {
    expect(of('ok')).toBe(ClaimantLock.OPEN);
    expect(of('reading')).toBe(ClaimantLock.CHECKING);
    expect(of('failed')).toBe(ClaimantLock.UNREADABLE);
  });

  it('even with a kept snapshot that says this person holds the phone', () => {
    expect(
      claimantLockOf({ auth, settled: true, snapshot: ana, read: 'failed' })
        .lock,
    ).not.toBe(ClaimantLock.OPEN);
  });
});
