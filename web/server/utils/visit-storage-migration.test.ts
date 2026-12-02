import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MediaKind } from '~/features/reports/types'
import { visitMediaExtension, visitMediaMime } from '~/features/visits/media'

// The storage migration spells out what the server writes (extensions in the policy, types in the
// bucket). Those are copies of `features/visits/media.ts`: this keeps them in step.

const SQL = readFileSync(
  new URL('../../supabase/migrations/20261202029000_oym_visit_storage.sql', import.meta.url),
  'utf8',
)

/** Every type a file of a visit may have: a photo (always a JPEG) and the two audio types the native app records. */
const VISIT_MEDIA_MIMES = ['image/jpeg', 'audio/webm', 'audio/mp4']

const extensions = /\\\.\(([a-z0-9|]+)\)\$'/.exec(SQL)?.[1]?.split('|') ?? []
const mimes = /allowed_mime_types\)\s*values[^]*?array\[([^\]]+)\]/.exec(SQL)?.[1]?.match(/'([^']+)'/g)?.map((m) => m.slice(1, -1)) ?? []

const MIGRATION_030 = readFileSync(
  new URL('../../supabase/migrations/20261202030000_oym_visit_report.sql', import.meta.url),
  'utf8',
)
/** The (type, extension) pairs `om_media_consistent` lets an audio be. */
const pairs = [...(/else \(lower\(btrim[^]*?in \(([^$]+)\)\s*end/.exec(MIGRATION_030)?.[1] ?? '').matchAll(/\('([^']+)', '([^']+)'\)/g)].map(
  (match) => [match[1], match[2]],
)

describe('the visit bucket and the code agree on what a visit file is', () => {
  it('every extension the policy allows is one the server writes, and every one it writes is allowed', () => {
    expect(extensions.length).toBeGreaterThan(0)
    const written = VISIT_MEDIA_MIMES.map((mime) =>
      visitMediaExtension(mime === 'image/jpeg' ? MediaKind.PHOTO : MediaKind.AUDIO, mime),
    )
    expect([...extensions].sort()).toEqual([...written].sort())
    expect([...extensions].sort()).toEqual(['jpg', 'm4a', 'webm'])
  })

  it('the bucket accepts exactly the types of those extensions', () => {
    const typesOf = extensions.map((extension) =>
      visitMediaMime(extension === 'jpg' ? MediaKind.PHOTO : MediaKind.AUDIO, extension),
    )
    expect([...mimes].sort()).toEqual([...typesOf].sort())
    expect([...mimes].sort()).toEqual([...VISIT_MEDIA_MIMES].sort())
  })

  it('the database\'s consistency check lets an audio be exactly the pairs the code does', () => {
    expect(pairs).toEqual([
      ['audio/webm', 'webm'],
      ['audio/mp4', 'm4a'],
    ])
    for (const [mime, extension] of pairs) {
      expect(visitMediaExtension(MediaKind.AUDIO, mime ?? '')).toBe(extension)
    }
  })
})

// The visitors' bucket takes exactly what the visits' bucket takes (the same server writes both),
// and only the folder's rule differs: a report, not a visit.
const VISITOR_SQL = readFileSync(
  new URL('../../supabase/migrations/20261202034000_oym_visitor_storage.sql', import.meta.url),
  'utf8',
)
const visitorExtensions = /\\\.\(([a-z0-9|]+)\)\$'/.exec(VISITOR_SQL)?.[1]?.split('|') ?? []
const visitorMimes =
  /allowed_mime_types\)\s*values[^]*?array\[([^\]]+)\]/.exec(VISITOR_SQL)?.[1]?.match(/'([^']+)'/g)?.map((m) => m.slice(1, -1)) ?? []

describe('the visitors bucket and the code agree on what a file is', () => {
  it('allows the same extensions and types as the visits bucket, which are the ones the server writes', () => {
    expect(visitorExtensions.length).toBeGreaterThan(0)
    expect([...visitorExtensions].sort()).toEqual([...extensions].sort())
    expect([...visitorMimes].sort()).toEqual([...mimes].sort())
    expect([...visitorMimes].sort()).toEqual([...VISIT_MEDIA_MIMES].sort())
  })

  it('is private, limited to the server\'s 4 MB, and never overwritten (no update policy)', () => {
    expect(VISITOR_SQL).toMatch(/values \('visitor-media', 'visitor-media', false, 4194304,/)
    expect(VISITOR_SQL).toMatch(/update storage\.buckets set public = false where id = 'visitor-media'/)
    expect(VISITOR_SQL).not.toMatch(/create policy \w+ on storage\.objects for (update|delete)/)
  })

  it('does not create om_try_uuid again, and creates no table', () => {
    expect(VISITOR_SQL).not.toMatch(/create function public\.om_try_uuid/)
    expect(VISITOR_SQL).not.toMatch(/create table/)
  })
})
