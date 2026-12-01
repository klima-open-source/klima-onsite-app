/**
 * What the native app is told besides who signed in: whether to show it the
 * native report, and the oldest build still welcome. Both are the server's to
 * decide, so the pilot can be widened or switched off without shipping an app.
 */
import type { H3Event } from 'h3'
import type { NativeClientConfig } from '~/features/auth/types'
import type { User } from '~/types/user'

export function nativeClientConfig(event: H3Event, user: User): NativeClientConfig {
  const config = useRuntimeConfig(event)
  return {
    reportScreen: config.nativeReportEnabled && user.nativeReport === true,
    minVersion: config.nativeMinVersion || null,
  }
}

/**
 * The tokens are in the body, so no cache — the phone's, a proxy's — may keep it.
 * The answer is refused the same way for both routes that issue a pair.
 */
export function noStore(event: H3Event): void {
  setResponseHeader(event, 'cache-control', 'no-store')
}

/** The `{ status, message }` body `normalizeError` reads, with its HTTP status. */
export function nativeError(event: H3Event, httpStatus: number, status: string, message: string) {
  setResponseStatus(event, httpStatus)
  return { status, message }
}
