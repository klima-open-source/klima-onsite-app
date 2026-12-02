import { AccountStatus } from '~/features/people/types';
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
