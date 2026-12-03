/**
 * What the native app is told besides who signed in: whether to show it the
 * native report, and the oldest build still welcome. Both are the server's to
 * decide, so the pilot can be widened or switched off without shipping an app.
 */
import type { H3Event } from 'h3'
import type { NativeClientConfig } from '~/features/auth/types'
import type { AccountEndReason, AccountStatus } from '~/features/people/types'
import type { User } from '~/types/user'

/** The refresh and the middleware say this when Supabase cannot be asked; the session stays. */
export const MESSAGE_SESSION_UNVERIFIED =
  'No pudimos verificar tu sesión. Intenta de nuevo en un momento.'
export const MESSAGE_SESSION_EXPIRED = 'Tu sesión venció. Inicia sesión de nuevo.'
export const MESSAGE_BAD_CREDENTIALS = 'Correo o contraseña incorrectos.'
export const MESSAGE_SERVER_UNREACHABLE = 'No hay conexión con el servidor. Intenta otra vez.'
export const MESSAGE_FEATURE_OFF = 'Esta función no está disponible.'

/**
 * The environment reaches `runtimeConfig` through `destr`, so an empty
 * `NUXT_NATIVE_REPORT_ENABLED=` arrives as `''` and `NUXT_NATIVE_MIN_VERSION=2`
 * as the number 2. Read both as what they are, not as what they were typed as:
 * the switch is on only for a literal `true`, and a version is a non-empty
 * string (a number is written out as it is).
 */
export function nativeClientConfig(
  event: H3Event,
  user: User,
  account: AccountStatus | null,
  endReason: AccountEndReason | null = null,
): NativeClientConfig {
  const config = useRuntimeConfig(event)
  const enabled: unknown = config.nativeReportEnabled
  const minVersion: unknown = config.nativeMinVersion
  return {
    reportScreen: enabled === true && user.nativeReport === true,
    minVersion:
      typeof minVersion === 'number'
        ? String(minVersion)
        : typeof minVersion === 'string' && minVersion !== ''
          ? minVersion
          : null,
    account,
    endReason,
  }
}

/**
 * The tokens are in the body, so no cache — the phone's, a proxy's — may keep it.
 * The answer is refused the same way for both routes that issue a pair.
 */
export function noStore(event: H3Event): void {
  setResponseHeader(event, 'cache-control', 'no-store')
}
