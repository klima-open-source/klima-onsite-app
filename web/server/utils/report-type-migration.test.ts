import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { reportTypeOf } from '~/features/reports/checklist'
import { ReportType, SafetyObservationKind, VarianceReason } from '~/features/reports/types'
import { UserRole } from '~/types/user'

// The safety and store migrations spell out what the code also says: which type each role's report gets,
// and the values of the new types. These keep the two in step, and keep the new reason in a transaction of
// its own.

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const files = readdirSync(MIGRATIONS)
  .filter((name) => name.endsWith('.sql'))
  .toSorted()
const sqlOf = (name: string) => readFileSync(new URL(name, MIGRATIONS), 'utf8')

/** The quoted values of the first `create type public.<name> as enum (…)` found. */
function enumValues(name: string): string[] {
  const pattern = new RegExp(`create type public\\.${name} as enum \\(([^)]*)\\)`)
  const created =
    files
      .map(sqlOf)
      .map((sql) => pattern.exec(sql)?.[1])
      .find(Boolean) ?? ''
  const added = files
    .map(sqlOf)
    .flatMap((sql) => [
      ...sql.matchAll(
        new RegExp(`alter type public\\.${name} add value (?:if not exists )?'([^']+)'`, 'g'),
      ),
    ])
    .map((match) => match[1] ?? '')
  return [...[...created.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? ''), ...added]
}

describe('the database and the code agree on whose report it is', () => {
  it('the trigger stamps the type through that one mapping', () => {
    const sql =
      files.map(sqlOf).findLast((text) => text.includes('function public.stamp_report_type()')) ??
      ''
    expect(sql).toContain('new.report_type := public.report_type_of_role(public.jwt_role());')
  })

  it("the database gives each role's report the type the screen asks for (`reportTypeOf`)", () => {
    const sql =
      files.map(sqlOf).findLast((text) => text.includes('function public.report_type_of_role(')) ??
      ''
    // The function's own body: the trigger and the reminders ask it.
    const body = /function public\.report_type_of_role\([^]*?\$\$([^]*?)\$\$/.exec(sql)?.[1] ?? ''
    const mapped = new Map(
      [...body.matchAll(/when '([^']+)' then '([^']+)'/g)].map((match) => [match[1], match[2]]),
    )
    const fallback = /else '([^']+)'\s*end::public\.report_type/.exec(body)?.[1]

    expect(mapped.size).toBeGreaterThan(0)
    for (const role of [...Object.values(UserRole), 'trabajador', 'inventado']) {
      expect(mapped.get(role) ?? fallback, role).toBe(reportTypeOf(role))
    }
  })

  it('the report types, the kinds of observation and the reasons are the same values on both sides', () => {
    expect(enumValues('report_type')).toEqual(Object.values(ReportType))
    expect(enumValues('safety_observation_kind')).toEqual(Object.values(SafetyObservationKind))
    expect(enumValues('variance_reason').toSorted()).toEqual(
      Object.values(VarianceReason).toSorted(),
    )
  })
})

describe('the new reason goes in a transaction of its own', () => {
  it('its migration adds the value and nothing else, and nothing in it or before it reads the value', () => {
    const adding = files.find((name) =>
      sqlOf(name).includes(`add value if not exists '${VarianceReason.SAFETY_WORK}'`),
    )
    expect(adding).toBeDefined()
    const statements = sqlOf(adding!)
      .split('\n')
      .filter((line) => !line.startsWith('--') && line.trim() !== '')
    expect(statements).toEqual([
      "set local lock_timeout = '3s';",
      `alter type public.variance_reason add value if not exists '${VarianceReason.SAFETY_WORK}';`,
    ])
    // A value cannot be used in the transaction that adds it: whatever reads it comes in a later file.
    const readers = files.filter(
      (name) => name !== adding && sqlOf(name).includes(`'${VarianceReason.SAFETY_WORK}'`),
    )
    expect(readers.length).toBeGreaterThan(0)
    expect(readers.every((name) => name > adding!)).toBe(true)
  })
})
