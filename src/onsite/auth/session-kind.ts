import { AccountEndReason, AccountStatus } from '~/features/people/types';
import type { User } from '~/types/user';
import type { CachedProfile } from './profile-cache';

/**
 * Whose session it is. The office signs in with an email and password; a
 * field person's phone holds an account of its own that has no email. The
 * server's own answer tells them apart (`toUser`: no email, no role), so a
 * profile saved by an older version needs no migration and nobody is signed out.
 */
export enum SessionKind {
  EMAIL = 'email',
  DEVICE = 'device',
}

export function sessionKind(profile: Pick<CachedProfile, 'user'>): SessionKind {
  return profile.user.email === '' ? SessionKind.DEVICE : SessionKind.EMAIL;
}

const KNOWN_ACCOUNTS: ReadonlySet<string> = new Set(
  Object.values(AccountStatus),
);

/** What the server said of the account; null when it said nothing or something this version does not know. */
export function readAccount(raw: unknown): AccountStatus | null {
  return typeof raw === 'string' && KNOWN_ACCOUNTS.has(raw)
    ? (raw as AccountStatus)
    : null;
}

/** Where the account stands, as of the last answer of the server; null = no account flow here (or not known yet). */
export function accountOf(
  profile: Pick<CachedProfile, 'client'>,
): AccountStatus | null {
  return readAccount((profile.client as { account?: unknown }).account);
}

/** A new account starts with no role at all (the server sends it empty on purpose; it is never coerced to one). */
export function hasNoRole(profile: Pick<CachedProfile, 'user'>): boolean {
  const role: string = profile.user.role;
  return role === '';
}

const KNOWN_REASONS: ReadonlySet<string> = new Set(
  Object.values(AccountEndReason),
);

/** Why the account no longer holds her person, as the server said; null when it said nothing or something this version does not know. */
export function readEndReason(raw: unknown): AccountEndReason | null {
  return typeof raw === 'string' && KNOWN_REASONS.has(raw)
    ? (raw as AccountEndReason)
    : null;
}

export function endReasonOf(
  profile: Pick<CachedProfile, 'client'>,
): AccountEndReason | null {
  return readEndReason((profile.client as { endReason?: unknown }).endReason);
}

/** The phone's own account no longer holds a person: she entered on another phone, her access was restored, or she was retired. */
export function isEndedDevice(
  profile: Pick<CachedProfile, 'user' | 'client'>,
): boolean {
  return (
    sessionKind(profile) === SessionKind.DEVICE &&
    accountOf(profile) === AccountStatus.DEACTIVATED
  );
}

/**
 * A phone's own account that no person has entered with: made only so that every attempt is counted against this
 * phone. For everything the shell decides it is as if there were no session.
 */
export function isIdleDevice(
  profile: Pick<CachedProfile, 'user' | 'client' | 'claimantPersonaId'>,
): boolean {
  return (
    sessionKind(profile) === SessionKind.DEVICE &&
    hasNoRole(profile) &&
    profile.claimantPersonaId === undefined &&
    !isEndedDevice(profile)
  );
}

/**
 * Whose everything personal on this phone is — the outbox, her month, her project — as a key. For the phone's own
 * account it is the PERSON the server says it holds, not the account: a person who enters on a new phone is a new
 * account, and what is hers follows her. The office's email accounts are their own id. An account that holds no
 * person yet (idle, or an older session whose person has not come with the next renewal) has no owner, except one that
 * already has a role, whose own id is what its reports were kept under before.
 */
export function ownerKeyOf(
  profile: Pick<CachedProfile, 'user'>,
): string | null {
  const { user } = profile;
  if (user.personId) return user.personId;
  if (sessionKind(profile) === SessionKind.EMAIL) return user.id;
  return hasNoRole(profile) ? null : user.id;
}

/**
 * The key a request is sent «as» (`sentAs`), and the key a person's data is kept under, for a user already in hand:
 * the owner key when there is one, the account's own id otherwise. The only way to say «as whom» to the net layer: a
 * raw `user.id` is the ACCOUNT, which for a phone's own account is not who the session is checked against.
 */
export function sentAsOf(user: User): string {
  return ownerKeyOf({ user }) ?? user.id;
}
