/**
 * What the database knows about an account that its token does not say: the role the person it holds has (the token
 * of a phone's anonymous account carries none), who she is, and where the account stands. The only file that knows
 * `my_role()` and `my_account_status()`.
 *
 * Every call carries the account's own token, never a service key, and is asked once per request: the answer is
 * kept in `event.context`, which is per request by construction. A database that does not have the functions yet
 * (the claims migration is not applied) answers «no role» and «no account flow»; an outage is never read that
 * way — it fails as a connection problem, so a phone is not told it holds nothing because the server is down.
 */
import type { H3Event } from 'h3'
import type { User } from '~/types/user'
import { z } from 'zod'
import { logger } from '~/core/logger'
import { AccountEndReason, AccountStatus } from '~/features/people/types'
import { UserRole } from '~/types/user'
import { apiError } from '~~/server/utils/api-error'
import { MESSAGE_SERVER_UNREACHABLE } from '~~/server/utils/native-client'
import { isMissingFunction, SupabaseApi, supabaseRequest } from '~~/server/utils/supabase'

enum Rpc {
  MY_ROLE = '/rpc/my_role',
  MY_ACCOUNT_STATUS = '/rpc/my_account_status',
  MY_ACCOUNT_END = '/rpc/my_account_end',
  MY_PERSON = '/rpc/my_person',
}

const APP_ROLES: readonly string[] = Object.values(UserRole)

/** The answer of an RPC, parsed with `schema`; null when the function is not there yet. */
async function ask<T>(
  event: H3Event,
  rpc: Rpc,
  accessToken: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  try {
    const answer = await supabaseRequest(event, SupabaseApi.REST, rpc, {
      method: 'POST',
      body: {},
      accessToken,
      tolerate: isMissingFunction,
    })
    return answer === null ? null : schema.parse(answer)
  } catch (err) {
    throw apiError('NETWORK', MESSAGE_SERVER_UNREACHABLE, err)
  }
}

/**
 * The user with the role the database gives her when the token gives none (`my_role()`: the token's or the approved
 * one). A token with a role is the answer and costs no call. An unknown role is kept verbatim, as `toUser` does:
 * the permissions have no entry for it, so it holds nothing.
 */
export async function withAccountRole(
  event: H3Event,
  user: User,
  accessToken: string,
): Promise<User> {
  if (user.role) return user

  event.context.accountRole ??= (await ask(event, Rpc.MY_ROLE, accessToken, z.string())) ?? ''
  const role = event.context.accountRole
  return {
    ...user,
    role: role as UserRole,
    // A person approved by claim has no web account to fall back on: the role the database gives is what lets her use
    // the native report (the global switch still decides). An e-mail account keeps its own flag, set by an admin.
    ...(APP_ROLES.includes(role) ? { nativeReport: true } : {}),
  }
}

/**
 * Where the account stands. An account that holds a role of the app is `activa`, which is what the database says
 * for it too, so it costs no call; every other asks (`my_account_status()`). Null when the database cannot say yet.
 */
export async function loadAccountStatus(
  event: H3Event,
  user: User,
  accessToken: string,
): Promise<AccountStatus | null> {
  if (APP_ROLES.includes(user.role)) return AccountStatus.ACTIVE

  if (event.context.accountStatus === undefined) {
    event.context.accountStatus = await ask(
      event,
      Rpc.MY_ACCOUNT_STATUS,
      accessToken,
      z.enum(AccountStatus),
    )
  }
  return event.context.accountStatus
}

const PersonSchema = z.object({ id: z.string().min(1), name: z.string().min(1) }).nullable()

/**
 * The person an account of a phone holds, with her own name, for the answer of a sign-in or a renewal: the phone keys
 * what is hers by the person, and shows her name. Only for an account whose role came from the database (an email
 * account has its own name and id). Never throws, like the rest of what follows a renewal: without it the user is as
 * she was and the phone asks again later.
 */
async function withPerson(event: H3Event, user: User, accessToken: string): Promise<User> {
  if (!APP_ROLES.includes(user.role)) return user
  try {
    const person = await ask(event, Rpc.MY_PERSON, accessToken, PersonSchema)
    return person ? { ...user, personId: person.id, name: user.name ?? person.name } : user
  } catch (err) {
    logger.error('account', err)
    return user
  }
}

/** Why a deactivated account lost her person: asked only when it did. Null when the database cannot say. */
async function endReasonOf(event: H3Event, accessToken: string): Promise<AccountEndReason | null> {
  try {
    return await ask(event, Rpc.MY_ACCOUNT_END, accessToken, z.enum(AccountEndReason).nullable())
  } catch (err) {
    logger.error('account', err)
    return null
  }
}

/**
 * The user and the account state to answer a sign-in or a renewal with. Asked only AFTER the auth API issued the
 * tokens — a renewal has already rotated the refresh token — so it never throws: a refresh token that is rotated
 * and not delivered is a session lost for good. When the database cannot say (it is down, or it answered something
 * this server does not know), the user keeps the role her token had (none: no permissions, fail closed) and the
 * account is null; the failure is logged and the phone asks again later. A phone's account that holds a person comes
 * with her id and her name; one that lost her, with why.
 */
export async function accountOf(
  event: H3Event,
  signedIn: User,
  accessToken: string,
): Promise<{ user: User; account: AccountStatus | null; endReason: AccountEndReason | null }> {
  let user = signedIn
  try {
    user = await withAccountRole(event, signedIn, accessToken)
  } catch (err) {
    logger.error('account', err)
  }
  // Only an account whose role the database gave holds a person: a role in the token is the operator's, and costs no call.
  if (!signedIn.role) user = await withPerson(event, user, accessToken)

  try {
    const account = await loadAccountStatus(event, user, accessToken)
    return {
      user,
      account,
      endReason: account === AccountStatus.DEACTIVATED ? await endReasonOf(event, accessToken) : null,
    }
  } catch (err) {
    logger.error('account', err)
    return { user, account: null, endReason: null }
  }
}
