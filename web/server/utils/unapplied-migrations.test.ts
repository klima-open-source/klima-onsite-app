import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Production's last migration (docs/operacion.md, «Despliegue de diciembre de 2026»). Every later one goes in
// alone, as `begin; set local lock_timeout = '3s'; <file>; commit;`, and carries that SET itself, as its first
// statement: whoever runs the file as it is (psql --single-transaction, the SQL editor) never waits without a
// limit behind a long transaction on `projects` or `storage.objects`.
const PRODUCTION_LAST_MIGRATION = '20261201000000'
const LOCK_TIMEOUT = "set local lock_timeout = '3s';"

const dir = new URL('../../supabase/migrations/', import.meta.url)
const unapplied = readdirSync(dir)
  .filter((name) => name.endsWith('.sql') && name.slice(0, 14) > PRODUCTION_LAST_MIGRATION)
  .sort()

/** The first line of a file that is neither a comment nor blank. */
function firstStatement(name: string): string | undefined {
  return readFileSync(new URL(name, dir), 'utf8')
    .split('\n')
    .find((line) => line.trim() !== '' && !line.trimStart().startsWith('--'))
}

describe('every migration production has not applied yet', () => {
  it('sets a 3 s lock timeout as its first statement', () => {
    expect(unapplied.length).toBeGreaterThanOrEqual(14)
    expect(unapplied.filter((name) => firstStatement(name) !== LOCK_TIMEOUT)).toEqual([])
  })
})
