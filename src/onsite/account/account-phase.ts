import { AccountStatus } from '~/features/people/types';
import { SessionStatus } from '../auth/auth-service';
import type { AuthState } from '../auth/auth-service';
import {
  accountOf,
  hasNoRole,
  SessionKind,
  sessionKind,
} from '../auth/session-kind';

/**
 * What a phone's own account is waiting for, for the screen that tells it.
 * Only a device session has one: the office's email sessions never do.
 */
export enum WaitingKind {
  /** A claim waits for the person who approves it. */
  PENDING = 'pending',
  /** Approved; the role comes with the next renewal of the session. */
  APPROVED = 'approved',
  REJECTED = 'rejected',
  /** Moved to another phone, retired, or the server ended the session. */
  DEACTIVATED = 'deactivated',
}

/** `null` for every session that is not waiting on something: email ones, signed out, a device account that is idle or already open. */
export function waitingKindOf(auth: AuthState): WaitingKind | null {
  if (auth.status === SessionStatus.EXPIRED) {
    return auth.profile && sessionKind(auth.profile) === SessionKind.DEVICE
      ? WaitingKind.DEACTIVATED
      : null;
  }
  if (auth.status !== SessionStatus.SIGNED_IN) return null;
  const { profile } = auth;
  if (sessionKind(profile) !== SessionKind.DEVICE || !hasNoRole(profile)) {
    return null;
  }
  switch (accountOf(profile)) {
    case AccountStatus.PENDING:
      return WaitingKind.PENDING;
    case AccountStatus.ACTIVE:
      return WaitingKind.APPROVED;
    case AccountStatus.REJECTED:
      return WaitingKind.REJECTED;
    case AccountStatus.DEACTIVATED:
      return WaitingKind.DEACTIVATED;
    case AccountStatus.UNCLAIMED:
    case null:
      return null;
  }
}

/** How the shell sees the phone's account when it decides where to open. */
export enum AccountPhase {
  /** Nothing of an account to route by: email sessions, signed out, restoring, an account that already has its home. */
  NONE = 'none',
  /** A device account that has claimed no one: for the shell it is as if signed out. */
  IDLE = 'idle',
  /** A device account waiting on something: its own screen. */
  WAITING = 'waiting',
}

export function accountPhaseOf(auth: AuthState): AccountPhase {
  if (waitingKindOf(auth) !== null) return AccountPhase.WAITING;
  if (
    auth.status === SessionStatus.SIGNED_IN &&
    sessionKind(auth.profile) === SessionKind.DEVICE &&
    hasNoRole(auth.profile)
  ) {
    return AccountPhase.IDLE;
  }
  return AccountPhase.NONE;
}
