import { SessionStatus } from '../auth/auth-service';
import type { AuthState } from '../auth/auth-service';
import { AccountStatus } from '~/features/people/types';
import {
  accountOf,
  hasNoRole,
  SessionKind,
  sessionKind,
} from '../auth/session-kind';

/** What Klima's side may show to whoever has the phone in her hand. */
export enum ClaimantLock {
  /** Nothing binds this session to a profile, or the profile holding the phone is the one it belongs to. */
  OPEN = 'open',
  /** The attendance read is not in yet: nothing of the account is drawn until it is. */
  CHECKING = 'checking',
  /** The current attendance profile is another person's. */
  OTHER = 'other',
  /** Attendance could not be read: nothing of the account is shown (it fails closed). */
  UNREADABLE = 'unreadable',
  /**
   * The account is past «sin reclamar» but nothing says whose it is (the cached profile was lost with a reinstall or
   * a cleared storage while the Keychain kept the session): it is shut for everyone until it is left and activated again.
   */
  UNBOUND = 'unbound',
  /** The profile that activated the account is no longer on this phone. */
  GONE = 'gone',
}

/** The part of the attendance snapshot the lock reads. */
export interface ProfilesOnPhone {
  profiles: ReadonlyArray<{ personaId: number; name: string }>;
  currentPersonaId: number | null;
}

export interface LockState {
  lock: ClaimantLock;
  /** The name of the profile that activated the account, for `OTHER`. */
  ownerName: string | null;
}

const OPEN: LockState = { lock: ClaimantLock.OPEN, ownerName: null };

/**
 * A phone's own account belongs to the attendance profile that sent its claim
 * (the only «biometric» there is: its face). Whoever holds the phone with
 * another profile as the current one sees this instead of the account — its
 * home, its waiting, its claim — and attendance, which never locks, is the way
 * to change it. The office's email sessions are not bound: they are open.
 */
export function claimantLockOf(input: {
  auth: AuthState;
  /** The first attendance read finished (whatever it said). */
  settled: boolean;
  /** Null when attendance could not be read. */
  snapshot: ProfilesOnPhone | null;
  /**
   * How the LAST read stands. The snapshot is kept across a failed read, so on its own it could still say «A holds the
   * phone» when B has marked since: only a read that succeeded and is not being redone opens an account.
   */
  read?: 'reading' | 'ok' | 'failed';
}): LockState {
  const { auth } = input;
  if (
    (auth.status !== SessionStatus.SIGNED_IN &&
      auth.status !== SessionStatus.EXPIRED) ||
    auth.profile === null ||
    sessionKind(auth.profile) !== SessionKind.DEVICE
  ) {
    return OPEN;
  }
  const claimant = auth.profile.claimantPersonaId;
  if (claimant === undefined) {
    // An account that has claimed no one has no owner to speak of; any other state without one is an owner we lost.
    const claimed =
      !hasNoRole(auth.profile) ||
      (accountOf(auth.profile) !== null &&
        accountOf(auth.profile) !== AccountStatus.UNCLAIMED);
    return claimed ? { lock: ClaimantLock.UNBOUND, ownerName: null } : OPEN;
  }
  if (!input.settled || input.read === 'reading') {
    return { lock: ClaimantLock.CHECKING, ownerName: null };
  }
  const { snapshot } = input;
  if (snapshot === null || input.read === 'failed')
    return { lock: ClaimantLock.UNREADABLE, ownerName: null };
  if (snapshot.currentPersonaId === claimant) return OPEN;
  const owner = snapshot.profiles.find(
    profile => profile.personaId === claimant,
  );
  return owner === undefined
    ? { lock: ClaimantLock.GONE, ownerName: null }
    : { lock: ClaimantLock.OTHER, ownerName: owner.name };
}
