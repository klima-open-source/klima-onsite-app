/**
 * @jest-environment node
 */
import { AccountStatus } from '~/features/people/types';
import { UserRole } from '~/types/user';
import type { User } from '~/types/user';
import type { CachedProfile } from '../../../src/onsite/auth/profile-cache';
import {
  accountOf,
  SessionKind,
  sessionKind,
} from '../../../src/onsite/auth/session-kind';

const USER: User = {
  id: 'u1',
  email: 'ana@example.com',
  name: 'Ana',
  role: UserRole.RESIDENT,
  avatar: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

function profile(user: User, account?: AccountStatus | null): CachedProfile {
  return {
    user,
    client: {
      reportScreen: true,
      minVersion: null,
      ...(account === undefined ? {} : { account }),
    } as CachedProfile['client'],
    savedAt: '2026-11-30T12:00:00.000Z',
  };
}

describe('the kind and the account of a session', () => {
  it('a session with an email is the office’s; one without is the phone’s own account', () => {
    expect(sessionKind(profile(USER))).toBe(SessionKind.EMAIL);
    expect(
      sessionKind(profile({ ...USER, email: '', role: '' as UserRole })),
    ).toBe(SessionKind.DEVICE);
  });

  it('a profile saved before the account existed has none: unknown, never an error', () => {
    expect(accountOf(profile(USER))).toBeNull();
    expect(accountOf(profile(USER, null))).toBeNull();
    expect(accountOf(profile(USER, AccountStatus.PENDING))).toBe(
      AccountStatus.PENDING,
    );
  });

  it('a state the app does not know reads as none', () => {
    const odd = profile(USER);
    (odd.client as unknown as Record<string, unknown>).account = 'otra_cosa';
    expect(accountOf(odd)).toBeNull();
  });
});
