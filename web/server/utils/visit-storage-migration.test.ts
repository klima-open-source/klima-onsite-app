import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { mediaExtension, mediaMime } from '~/features/reports/media'
import { MediaKind } from '~/features/reports/types'

// The storage migration spells out what the server writes (extensions in the policy, types in the
// bucket). Those are copies of `features/reports/media.ts`: this keeps them in step.

const SQL = readFileSync(
  new URL('../../supabase/migrations/20261202029000_oym_visit_storage.sql', import.meta.url),
  'utf8',
)

const extensions = /\\\.\(([a-z0-9|]+)\)\$'/.exec(SQL)?.[1]?.split('|') ?? []
const mimes = /allowed_mime_types\)\s*values[^]*?array\[([^\]]+)\]/.exec(SQL)?.[1]?.match(/'([^']+)'/g)?.map((m) => m.slice(1, -1)) ?? []

describe('the visit bucket and the code agree on what a visit file is', () => {
  it('every extension the policy allows is one the server writes, and every one it writes is allowed', () => {
    expect(extensions.length).toBeGreaterThan(0)
    const audio = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'].map((mime) => mediaExtension(MediaKind.AUDIO, mime))
    expect([...extensions].sort()).toEqual([...audio, mediaExtension(MediaKind.PHOTO, 'image/jpeg')].sort())
  })

  it('the bucket accepts exactly the types of those extensions', () => {
    const typesOf = extensions.map((extension) =>
      mediaMime(extension === 'jpg' ? MediaKind.PHOTO : MediaKind.AUDIO, extension),
    )
    expect([...mimes].sort()).toEqual([...typesOf].sort())
  })
})
