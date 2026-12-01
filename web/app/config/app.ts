/**
 * The half of the configuration that is not environment-driven.
 *
 * Everything here changes once per project, not once per deploy — so it is a
 * plain module, importable from anywhere including Nitro, with no `useRuntimeConfig()`
 * and no context to be inside of.
 *
 * The env-driven half lives in `runtimeConfig` (`nuxt.config.ts`) and is read
 * with `useRuntimeConfig()`: API base URLs, the auth feature flags and the
 * cookie options. That split is the Nuxt idiom, and it is also the honest one —
 * a value you would never change per environment does not belong in `.env`.
 */
export const APP_BRANDING = {
  name: 'Klima Onsite',
  logo: '/logo.svg',
  favicon: '/favicon.svg',
  seo: {
    title: 'Klima Onsite',
    description: 'Reportes diarios de obra, con o sin señal.',
  },
} as const

/** Where an anonymous visitor is sent, and where a completed sign-in lands. */
export const AUTH_LOGIN_PATH = '/login'
export const AUTH_DEFAULT_REDIRECT_PATH = '/'
/** Under the login path on purpose: both must be reachable without a session. */
export const AUTH_RECOVER_PATH = '/login/recuperar'
export const AUTH_NEW_PASSWORD_PATH = '/login/nueva-clave'

/**
 * Every project is in Colombia, and "today" on site must not depend on where
 * the server runs: a report written at 7 pm is still that day's report.
 */
export const APP_TIME_ZONE = 'America/Bogota'
export const APP_LOCALE = 'es-CO'

/** Colombia has no daylight saving, so a fixed offset delimits a day on site. */
export const APP_UTC_OFFSET = '-05:00'

/**
 * The element that holds each page's content: where «Ir al contenido» leads,
 * and where focus goes when the control that held it disappears.
 */
export const MAIN_CONTENT_ID = 'main-content'
