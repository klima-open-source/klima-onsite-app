import { describe, expect, it } from 'vitest'
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules'
import { PresenceEventSchema, PresenceEventsRequestSchema } from '~/features/presence/schemas'
import { PresenceKind, PresenceOutcome } from '~/features/presence/types'

// What the phone sends about entering and leaving a farm: the fact, never a position. Each entry is read on
// its own (an unreadable one is answered `invalido` in its place); the batch is refused only as a whole shape.

const ID = '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const FARM = '6a3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e'
const DEVICE = '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b'

const entry = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  projectId: FARM,
  kind: PresenceKind.ARRIVAL,
  occurredAt: '2026-12-02T10:00:00-05:00',
  deviceId: DEVICE,
  ...extra,
})

describe('PresenceEventSchema', () => {
  it('reads the fact and the claims a phone sends', () => {
    expect(
      PresenceEventSchema.parse(
        entry({ radiusM: 300, mocked: false, elapsedMs: 120000, bootCount: 7, autoTime: true }),
      ),
    ).toEqual({
      id: ID,
      projectId: FARM,
      kind: 'llegada',
      occurredAt: '2026-12-02T10:00:00-05:00',
      deviceId: DEVICE,
      accountId: null,
      exitObserved: null,
      radiusM: 300,
      mocked: false,
      elapsedMs: 120000,
      bootCount: 7,
      autoTime: true,
    })
  })

  it('takes the times a phone writes: Z, ±HH:MM or ±HHMM, with or without seconds and fractions', () => {
    for (const [sent, read] of [
      ['2026-12-02T15:00:00.000Z', '2026-12-02T15:00:00.000Z'],
      ['2026-12-02T15:00Z', '2026-12-02T15:00Z'],
      ['2026-12-02T10:00:00-05:00', '2026-12-02T10:00:00-05:00'],
      // Java and Kotlin formatters write the offset without a colon: it is read as the standard form.
      ['2026-12-02T10:00:00-0500', '2026-12-02T10:00:00-05:00'],
      ['2026-12-02T20:30:00.123+0530', '2026-12-02T20:30:00.123+05:30'],
    ] as const) {
      expect(PresenceEventSchema.parse(entry({ occurredAt: sent })).occurredAt).toBe(read)
    }
    // A time with no offset is no moment; nor is a bare hour offset.
    for (const refused of [
      '2026-12-02T10:00:00',
      '2026-12-02T10:00:00+05',
      '2026-12-02 10:00:00Z',
    ]) {
      expect(PresenceEventSchema.safeParse(entry({ occurredAt: refused })).success).toBe(false)
    }
  })

  it('a departure says whether the leaving was seen; not said or unreadable is left empty, never true', () => {
    const departure = (exitObserved: unknown) =>
      PresenceEventSchema.parse(entry({ kind: PresenceKind.DEPARTURE, exitObserved })).exitObserved
    expect(departure(true)).toBe(true)
    expect(departure(false)).toBe(false)
    expect(departure(undefined)).toBeNull()
    expect(departure('true')).toBeNull()
    expect(departure(1)).toBeNull()
  })

  it('the account that recorded it is kept to be checked, and only a readable one', () => {
    const ACCOUNT = '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
    expect(PresenceEventSchema.parse(entry({ accountId: ACCOUNT })).accountId).toBe(ACCOUNT)
    expect(PresenceEventSchema.parse(entry({ accountId: null })).accountId).toBeNull()
    expect(PresenceEventSchema.parse(entry()).accountId).toBeNull()
    // Sent and unreadable: the entry cannot be checked, so it cannot be stored.
    expect(PresenceEventSchema.safeParse(entry({ accountId: 'Otto' })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ accountId: 42 })).success).toBe(false)
  })

  it('an entry carrying a position, or an author, keeps none of it', () => {
    const parsed = PresenceEventSchema.parse(
      entry({
        latitude: 9.51234,
        longitude: -74.49876,
        accuracyM: 12.5,
        accuracy: 12.5,
        distanceM: 41.7,
        location: { latitude: 9.51234, longitude: -74.49876 },
        userId: FARM,
        userRole: 'admin',
      }),
    )
    expect(JSON.stringify(parsed)).not.toMatch(
      /9\.51234|74\.49876|12\.5|41\.7|latitude|longitude|accuracy|distance|location|user/i,
    )
    expect(Object.keys(parsed).sort()).toEqual([
      'accountId',
      'autoTime',
      'bootCount',
      'deviceId',
      'elapsedMs',
      'exitObserved',
      'id',
      'kind',
      'mocked',
      'occurredAt',
      'projectId',
      'radiusM',
    ])
  })

  it('a claim that is missing or cannot be read is empty, never a reason to lose the entry', () => {
    expect(PresenceEventSchema.parse(entry())).toMatchObject({
      radiusM: null,
      mocked: null,
      elapsedMs: null,
      bootCount: null,
      autoTime: null,
    })
    expect(
      PresenceEventSchema.parse(
        entry({ radiusM: 50, mocked: 'si', elapsedMs: -1, bootCount: 1.5, autoTime: 1 }),
      ),
    ).toMatchObject({
      radiusM: null,
      mocked: null,
      elapsedMs: null,
      bootCount: null,
      autoTime: null,
    })
    expect(PresenceEventSchema.parse(entry({ radiusM: 2001 })).radiusM).toBeNull()
    expect(PresenceEventSchema.parse(entry({ radiusM: 2000 })).radiusM).toBe(2000)
  })

  it('what the database cannot store makes the entry unreadable', () => {
    expect(PresenceEventSchema.safeParse(entry({ id: 'x' })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ id: undefined })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ projectId: 'Magangué' })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ kind: 'entrada' })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ occurredAt: 'ayer' })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ deviceId: undefined })).success).toBe(false)
    expect(PresenceEventSchema.safeParse(entry({ deviceId: 'teléfono' })).success).toBe(false)
    expect(PresenceEventSchema.safeParse('basura').success).toBe(false)
  })
})

describe('PresenceEventsRequestSchema', () => {
  it('takes from one to fifty entries, each read later on its own', () => {
    expect(PRESENCE_MAX_EVENTS_PER_REQUEST).toBe(50)
    expect(PresenceEventsRequestSchema.parse({ events: [entry(), 'basura'] }).events).toHaveLength(
      2,
    )
    expect(
      PresenceEventsRequestSchema.safeParse({ events: Array.from({ length: 50 }, () => entry()) })
        .success,
    ).toBe(true)

    for (const body of [
      { events: [] },
      { events: Array.from({ length: 51 }, () => entry()) },
      { events: 'x' },
      {},
      null,
    ]) {
      const parsed = PresenceEventsRequestSchema.safeParse(body)
      expect(parsed.success).toBe(false)
      expect(parsed.error?.issues[0]?.message).toBe('Datos inválidos.')
    }
  })

  it("the phone's clock is a claim: unreadable, it is left out", () => {
    expect(
      PresenceEventsRequestSchema.parse({ events: [entry()], clientNow: '2026-12-02T15:00:00Z' })
        .clientNow,
    ).toBe('2026-12-02T15:00:00Z')
    expect(
      PresenceEventsRequestSchema.parse({ events: [entry()], clientNow: 'ahora' }).clientNow,
    ).toBeUndefined()
  })
})

describe('the wire values', () => {
  it("are the database's labels", () => {
    expect(Object.values(PresenceKind)).toEqual(['llegada', 'salida'])
    expect(Object.values(PresenceOutcome)).toEqual([
      'guardado',
      'repetido',
      'invalido',
      'antiguo',
      'sin_terminos',
      'granja_desconocida',
      'tope_diario',
      'cuenta_distinta',
    ])
  })
})
