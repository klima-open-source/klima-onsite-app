import { describe, expect, it } from 'vitest'
import {
  copyWorthStoring,
  newestCopy,
  PageAnswer,
  pageAnswerOf,
  shellAssets,
} from '~/utils/offline-pages'

/** The head of a page as the server renders it (trimmed). */
const PAGE = `<!DOCTYPE html><html lang="es"><head>
<script type="importmap">{"imports":{"#entry":"/_nuxt/87U8cxdv.js"}}</script>
<link rel="stylesheet" href="/_nuxt/entry.5MZECSsy.css" crossorigin>
<link rel="modulepreload" as="script" crossorigin href="/_nuxt/87U8cxdv.js">
<link rel="modulepreload" as="script" crossorigin href="/_nuxt/k_Mim5v32.js">
<script type="module" src="/_nuxt/87U8cxdv.js" crossorigin></script>
<link rel="prefetch" as="script" crossorigin href="/_nuxt/DrCB5D1o2.js">
<link rel="icon" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest">
</head><body><div id="__nuxt"></div>
<script>window.__NUXT__={config:{app:{buildAssetsDir:"/_nuxt/",cdnURL:""}}}</script></body></html>`

describe('shellAssets', () => {
  it('lists what the page needs to start — scripts, preloaded modules, stylesheets — once each', () => {
    expect(shellAssets(PAGE).sort()).toEqual(
      ['/_nuxt/87U8cxdv.js', '/_nuxt/entry.5MZECSsy.css', '/_nuxt/k_Mim5v32.js'].sort(),
    )
  })

  it('leaves out what the page only prefetches for later screens', () => {
    expect(shellAssets(PAGE)).not.toContain('/_nuxt/DrCB5D1o2.js')
  })

  it('leaves out what is not a build file: icons, the manifest, inline scripts', () => {
    const files = shellAssets(PAGE)
    expect(files).not.toContain('/favicon.svg')
    expect(files.every((file) => /^\/_nuxt\/.+\.(js|css)$/.test(file))).toBe(true)
  })

  it('reads the attributes in any order and quoting', () => {
    const html = `<link href='/_nuxt/a.css' rel='stylesheet'><script crossorigin src="/_nuxt/b.js" type="module"></script>`
    expect(shellAssets(html).sort()).toEqual(['/_nuxt/a.css', '/_nuxt/b.js'])
  })

  it('finds nothing in a page that asks for no build files', () => {
    expect(shellAssets('<html><body>Sin señal</body></html>')).toEqual([])
  })
})

describe('pageAnswerOf', () => {
  const answer = (status: number, url = 'https://klima.app/', redirected = false) =>
    pageAnswerOf({ status, url, redirected })

  it('keeps the page itself', () => {
    expect(answer(200)).toBe(PageAnswer.PAGE)
  })

  it('reads a redirect to sign in as a session that ended: the copy stays', () => {
    expect(answer(200, 'https://klima.app/login?redirect=%2F', true)).toBe(PageAnswer.SIGNED_OUT)
    expect(answer(200, 'https://klima.app/login/recuperar', true)).toBe(PageAnswer.SIGNED_OUT)
  })

  it('reads a redirect anywhere else as a page that is no longer this person’s: the copy goes', () => {
    expect(answer(200, 'https://klima.app/tablero', true)).toBe(PageAnswer.MOVED)
    // Only the sign-in page itself, not a path that starts with the same letters.
    expect(answer(200, 'https://klima.app/loginx', true)).toBe(PageAnswer.MOVED)
  })

  it('reads any other answer as the server failing: nothing changes', () => {
    for (const status of [500, 502, 503, 504, 404, 0])
      expect(answer(status)).toBe(PageAnswer.FAILED)
  })
})

describe('copyWorthStoring', () => {
  const page = {
    type: 'basic' as ResponseType,
    status: 200,
    redirected: false,
    url: 'https://klima.app/',
  }

  it('stores the page itself', () => {
    expect(copyWorthStoring(page)).toBe(true)
  })

  it('never stores a navigation’s redirect, which comes back opaque and empty', () => {
    expect(copyWorthStoring({ ...page, type: 'opaqueredirect', status: 0 })).toBe(false)
  })

  it('never stores a redirect followed, an error or another origin’s answer', () => {
    expect(copyWorthStoring({ ...page, redirected: true, url: 'https://klima.app/login' })).toBe(
      false,
    )
    expect(copyWorthStoring({ ...page, status: 502 })).toBe(false)
    expect(copyWorthStoring({ ...page, type: 'opaque', status: 0 })).toBe(false)
  })
})

describe('newestCopy', () => {
  const copy = (url: string, date: string | null) => ({ url: `https://klima.app${url}`, date })

  it('keeps the newest copy by the server’s date, whatever order they were stored in', () => {
    const older = copy('/', 'Mon, 30 Nov 2026 10:00:00 GMT')
    const newer = copy('/?k=cierre&p=2', 'Mon, 30 Nov 2026 18:00:00 GMT')
    expect(newestCopy([older, newer])).toBe(newer)
    expect(newestCopy([newer, older])).toBe(newer)
  })

  it('prefers the page itself over a copy with a query when the dates do not tell', () => {
    const plain = copy('/', null)
    const query = copy('/?k=1&p=2', null)
    expect(newestCopy([query, plain])).toBe(plain)
  })

  it('has nothing to keep when there is no copy', () => {
    expect(newestCopy([])).toBeUndefined()
  })
})
