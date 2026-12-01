/**
 * The pages the phone keeps for use without signal, and where. Shared with the
 * service worker (`service-worker/sw.ts`), so nothing here may touch the page
 * (`window`, `localStorage`): a worker has neither.
 */
import { AUTH_LOGIN_PATH } from '~/config/app'

export const FIELD_PAGES_CACHE = 'field-pages'
export const FIELD_PAGES = ['/'] as const

/**
 * The copy a new version of the app keeps of the field pages while it waits to
 * take over: built by that same version, so it asks for the build files that
 * version stores. It replaces the copy in `FIELD_PAGES_CACHE` when it takes over.
 */
export const FIELD_PAGES_NEXT_CACHE = 'field-pages-next'

/**
 * The build files an older copy of a field page still needs, kept when a new
 * version takes over without a copy of its own (nobody was signed in when it
 * installed): whoever had the page without signal keeps it, on the version it
 * was built with, until a fresh copy replaces it.
 */
export const FIELD_PAGES_FILES_CACHE = 'field-pages-files'

/** Where the build files are served from. */
export const BUILD_ASSETS_PREFIX = '/_nuxt/'

/**
 * What a page tells the service workers when its person signs out: no copy of a
 * page fetched before this moment may be stored, or the next person to pick up
 * the phone would open it as the last one.
 */
export const FORGET_COPIES_MESSAGE = 'klima-forget-copies'

const BUILD_FILE = /^\/_nuxt\/[\w.-]+\.(?:js|css)$/
const TAG = /<(script|link)\b[^>]*>/gi
const SRC = /\ssrc=["']([^"']+)["']/i
const HREF = /\shref=["']([^"']+)["']/i
const REL = /\srel=["']([^"']+)["']/i
/** What a page loads to start: its stylesheets and the modules it preloads. Prefetches are for later. */
const STARTING_RELS = ['modulepreload', 'stylesheet']

/**
 * The build files a page needs to start — its scripts, the modules it preloads
 * and its stylesheets — by path. A stored page is only worth serving if every
 * one of them is stored too: one missing and the page never starts. What it
 * only prefetches, for screens it may open later, does not count.
 */
export function shellAssets(html: string): string[] {
  const files = new Set<string>()
  for (const [tag, name = ''] of html.matchAll(TAG)) {
    const file = startingFile(tag, name)
    if (file && BUILD_FILE.test(file)) files.add(file)
  }
  return [...files]
}

/** The file a `<script>` or `<link>` loads for the page to start, if it loads one. */
function startingFile(tag: string, name: string): string | undefined {
  if (name.toLowerCase() === 'script') return SRC.exec(tag)?.[1]
  const rels = REL.exec(tag)?.[1]?.toLowerCase().split(/\s+/) ?? []
  return rels.some((rel) => STARTING_RELS.includes(rel)) ? HREF.exec(tag)?.[1] : undefined
}

/** What the server's answer for a field page means for the copy kept of it. */
export enum PageAnswer {
  /** The page itself: worth keeping, if it runs on this version. */
  PAGE = 'page',
  /**
   * Sent to sign in: the session ended. The copy stays — the report screen says
   * the session closed, and reports can still be recorded without signal.
   */
  SIGNED_OUT = 'signed_out',
  /** Sent somewhere else: the page is no longer this person's (another role, another home). The copy goes. */
  MOVED = 'moved',
  /** No proper answer (a server error): nothing changes, and it is asked again later. */
  FAILED = 'failed',
}

const OK = 200

/** Only a redirect speaks for the person; anything but the page itself is the server failing. */
export function pageAnswerOf(
  response: Pick<Response, 'status' | 'redirected' | 'url'>,
): PageAnswer {
  if (response.redirected) {
    const { pathname } = new URL(response.url)
    const toSignIn = pathname === AUTH_LOGIN_PATH || pathname.startsWith(`${AUTH_LOGIN_PATH}/`)
    return toSignIn ? PageAnswer.SIGNED_OUT : PageAnswer.MOVED
  }
  return response.status === OK ? PageAnswer.PAGE : PageAnswer.FAILED
}

/**
 * Whether a response may become the stored copy of a field page: the page
 * itself, read in full. A navigation's redirect comes back opaque — no body, no
 * status — and must never be taken for the page.
 */
export function copyWorthStoring(
  response: Pick<Response, 'type' | 'status' | 'redirected' | 'url'>,
): boolean {
  return response.type === 'basic' && pageAnswerOf(response) === PageAnswer.PAGE
}

/** A stored copy of a page, as a cache holds it: its address and the server's `Date`. */
export interface StoredCopy {
  url: string
  date: string | null
}

/**
 * Of several copies of one page — older versions of the app stored `/?k=…`
 * apart from `/` — the one to keep: the newest by the server's `Date`, and the
 * one without a query when that does not tell them apart. Never the order they
 * were stored in.
 */
export function newestCopy<T extends StoredCopy>(copies: readonly T[]): T | undefined {
  const time = (copy: T) => Date.parse(copy.date ?? '') || 0
  const plain = (copy: T) => (new URL(copy.url).search === '' ? 1 : 0)
  return [...copies].sort((a, b) => time(b) - time(a) || plain(b) - plain(a))[0]
}
