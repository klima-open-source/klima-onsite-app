import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  PRESENCE_CLOCK_AHEAD_MINUTES,
  PRESENCE_MAX_AGE_DAYS,
  PRESENCE_MAX_EVENTS_PER_DAY,
  PRESENCE_MAX_EVENTS_PER_REQUEST,
  PRESENCE_MAX_FARMS,
} from '~/features/presence/rules'

// The database enforces its own copy of these numbers (the migration names each one next to where it applies):
// this keeps the phone's and the server's copy in step with it.

const SQL = readFileSync(
  new URL('../../../supabase/migrations/20261202050000_site_presence.sql', import.meta.url),
  'utf8',
)

describe('the presence numbers and the database agree', () => {
  it.each([
    [
      'PRESENCE_MAX_EVENTS_PER_REQUEST',
      `jsonb_array_length(p_events) > ${PRESENCE_MAX_EVENTS_PER_REQUEST} then`,
    ],
    [
      'PRESENCE_MAX_EVENTS_PER_DAY',
      `) >= ${PRESENCE_MAX_EVENTS_PER_DAY} then   -- PRESENCE_MAX_EVENTS_PER_DAY`,
    ],
    [
      'PRESENCE_MAX_AGE_DAYS',
      `v_now - interval '${PRESENCE_MAX_AGE_DAYS} days' then   -- PRESENCE_MAX_AGE_DAYS`,
    ],
    [
      'PRESENCE_CLOCK_AHEAD_MINUTES',
      `v_occurred > v_now + interval '${PRESENCE_CLOCK_AHEAD_MINUTES} minutes'`,
    ],
    ['PRESENCE_MAX_FARMS', `limit ${PRESENCE_MAX_FARMS};   -- PRESENCE_MAX_FARMS`],
  ])('%s is the one the database applies', (_name, applied) => {
    expect(SQL).toContain(applied)
  })

  it('and the header names the same values', () => {
    expect(SQL).toMatch(
      new RegExp(`PRESENCE_MAX_EVENTS_PER_REQUEST ${PRESENCE_MAX_EVENTS_PER_REQUEST}\\b`),
    )
    expect(SQL).toMatch(new RegExp(`PRESENCE_MAX_EVENTS_PER_DAY ${PRESENCE_MAX_EVENTS_PER_DAY}\\b`))
    expect(SQL).toMatch(new RegExp(`PRESENCE_MAX_AGE_DAYS ${PRESENCE_MAX_AGE_DAYS}\\b`))
    expect(SQL).toMatch(
      new RegExp(`PRESENCE_CLOCK_AHEAD_MINUTES ${PRESENCE_CLOCK_AHEAD_MINUTES}\\b`),
    )
    expect(SQL).toMatch(new RegExp(`PRESENCE_MAX_FARMS ${PRESENCE_MAX_FARMS}\\b`))
  })
})
