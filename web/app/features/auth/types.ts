import type { AccountStatus } from '~/features/people/types'
import type { User } from '~/types/user'

/**
 * What the login form collects. The browser sends this to *this app*, never to
 * the auth API — `server/utils/auth-api.ts` is what translates it to whatever
 * the backend expects.
 */
export interface SignInRequest {
  email: string
  password: string
}

/**
 * What this app's own `/api/auth/*` routes answer to the browser: who signed in.
 * The tokens are not in it — they stay in httpOnly cookies, unreadable by JS.
 */
export interface SessionResponse {
  user: User
}

/** What the native app reads after signing in or renewing: whether to show the native report, and the oldest build still welcome. */
export interface NativeClientConfig {
  reportScreen: boolean
  /** `x.y.z`; null when there is no minimum. Below it the app asks to update — and keeps sending. */
  minVersion: string | null
  /**
   * Where the account stands (`my_account_status()`); null when the database cannot say yet (the claims migration
   * is not applied), which the phone reads as «no account flow here».
   */
  account: AccountStatus | null
}

export interface NativeSessionTokens {
  accessToken: string
  refreshToken: string
}

/**
 * What `/api/auth/native/*` answers: unlike the cookie routes, the tokens are in
 * the body, because the native app has no cookies and keeps them in the
 * Keychain/Keystore.
 */
export interface NativeSessionResponse {
  user: User
  session: NativeSessionTokens
  client: NativeClientConfig
}

/** What `GET /api/auth/native/claim-status` answers: only where the account stands. The role comes with the next refresh. */
export interface ClaimStatusResponse {
  account: AccountStatus | null
}

/**
 * What `GET /api/auth/native/config` answers to anyone, before the phone has an account: whether claims are open and
 * whether the consent text they rest on is published. Two values, no counts; cacheable for a short while.
 */
export interface NativePublicConfig {
  claimsOpen: boolean
  consentPublished: boolean
}

/**
 * What `POST /api/auth/native/activate` and `/cedula-login` answer: who the device account is now, with her role, and
 * the state of her account. The session is NOT in it: the phone already holds the one of its device account (from
 * `POST /api/auth/native/device`) and keeps it.
 */
export interface NativeEntryResponse {
  user: User
  client: NativeClientConfig
}
