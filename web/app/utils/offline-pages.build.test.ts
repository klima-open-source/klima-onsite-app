/**
 * Checks the build itself, when there is one: `bun run build`, then `bun run test`.
 *
 * The service worker serves a stored page only if every file it needs to start
 * is in its precache, and a new version that cannot stage its own page fails to
 * install. A build that leaves one of those files out of the precache — a
 * manifest transform, a chunk over workbox's size limit — would make every
 * phone refuse its copies and never update. This fails the build's tests first.
 *
 * What the server puts in the HTML of a page comes from the renderer's own
 * table (`precomputed.mjs`); on 2026-12-01 it matched the rendered `/login`
 * file for file. Without a build there is nothing to check: the suite says so,
 * as a skipped test, instead of passing.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { BUILD_ASSETS_PREFIX } from '~/utils/offline-pages'

const OUTPUT = fileURLToPath(new URL('../../.output/', import.meta.url))
const SERVICE_WORKER = `${OUTPUT}public/sw.js`
const RENDERER = `${OUTPUT}server/chunks/virtual/precomputed.mjs`
const built = existsSync(SERVICE_WORKER)

/** The pages the phone opens first, each with the layout it renders in. */
const START_PAGES = [
  { path: '/', modules: ['layouts/field.vue', 'pages/index.vue'] },
  { path: '/login', modules: ['layouts/auth.vue', 'pages/login/index.vue'] },
]

const Files = z.record(z.string(), z.object({ file: z.string() }))
/** The part of the renderer's table that decides a page's scripts, preloads and styles. */
const RendererSchema = z.object({
  default: z.object({
    entrypoints: z.array(z.string()),
    dependencies: z.record(
      z.string(),
      z.object({ scripts: Files, styles: Files, preload: Files, prefetch: Files }),
    ),
  }),
})

/** Every file the service worker stores on install, by path. */
function precached(): Set<string> {
  const source = readFileSync(SERVICE_WORKER, 'utf8')
  const urls = [...source.matchAll(/url:\s*[`"']([^`"']+)[`"']/g)].map(([, url = '']) => url)
  return new Set(urls.map((url) => `/${url.replace(/^\//, '')}`))
}

/** What the server's HTML for these modules loads to start: never what it only prefetches. */
async function startingFiles(modules: string[]): Promise<string[]> {
  const renderer = RendererSchema.parse(await import(pathToFileURL(RENDERER).href)).default
  const files = new Set<string>()
  for (const id of [...renderer.entrypoints, ...modules]) {
    const deps = renderer.dependencies[id]
    expect(deps, `the renderer no longer lists ${id}`).toBeDefined()
    for (const group of [deps?.scripts, deps?.styles, deps?.preload]) {
      for (const { file } of Object.values(group ?? {})) files.add(`${BUILD_ASSETS_PREFIX}${file}`)
    }
  }
  return [...files]
}

describe('the build (skipped without `.output`: run `bun run build` first)', () => {
  it.skipIf(!built).each(START_PAGES)(
    'stores every file $path needs to start in the precache',
    async ({ modules }) => {
      const files = await startingFiles(modules)
      expect(files.length).toBeGreaterThan(0)
      expect(files.filter((file) => !precached().has(file))).toEqual([])
    },
  )
})
