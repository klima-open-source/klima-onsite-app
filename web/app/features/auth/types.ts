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
