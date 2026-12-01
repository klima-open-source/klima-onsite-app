import { describe, expect, it } from 'vitest'
import { ClientPlatform } from '~/features/terms/types'
import {
  VisitCloseRequestSchema,
  VisitFixesRequestSchema,
  VisitFixSchema,
  VisitOpenRequestSchema,
} from '~/features/visits/schemas'
import { FixKind, FixStatus, PlaceStatus } from '~/features/visits/types'

const ID = '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d'
const OTHER = '6a3c2d1e-0f9a-4b8c-9d7e-6f5a4b3c2d1e'

const fix = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  kind: FixKind.OPENING,
  status: FixStatus.OK,
  capturedAt: '2026-12-02T10:00:00-05:00',
  place: PlaceStatus.ON_FARM,
  radiusM: 300,
  mocked: false,
  ...extra,
})

const open = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  projectId: OTHER,
  openedAt: '2026-12-02T10:00:00-05:00',
  clientNow: '2026-12-02T10:00:05-05:00',
  platform: ClientPlatform.ANDROID,
  appVersion: '1.0.0',
  deviceId: OTHER,
  ...extra,
})

describe('VisitFixSchema', () => {
  it('a reading that did not come says why, and nothing else is asked of it', () => {
    const parsed = VisitFixSchema.parse({
      id: ID,
      kind: FixKind.DURING,
      status: FixStatus.NO_PERMISSION,
      capturedAt: '2026-12-02T10:00:00Z',
      place: PlaceStatus.UNKNOWN,
    })
    expect(parsed).toMatchObject({ status: 'sin_permiso', place: 'sin_ubicacion', radiusM: null, otherProjectId: null })
    // What the database would coerce, the schema coerces the same way.
    expect(VisitFixSchema.parse({ ...fix(), status: 'roto' }).status).toBe(FixStatus.NO_READING)
    expect(VisitFixSchema.parse({ ...fix(), place: 'cerca de ti' }).place).toBe(PlaceStatus.UNKNOWN)
    // What cannot be coerced cannot be stored: the element is unreadable.
    expect(VisitFixSchema.safeParse({ ...fix(), kind: 'otra' }).success).toBe(false)
    expect(VisitFixSchema.safeParse({ ...fix(), id: 'x' }).success).toBe(false)
    expect(VisitFixSchema.safeParse({ ...fix(), capturedAt: 'ayer' }).success).toBe(false)
  })

  it('a reading carrying a position keeps none of it', () => {
    const parsed = VisitFixSchema.parse(
      fix({ latitude: 9.51, longitude: -74.49, accuracyM: 12, accuracy: 12, distanceM: 40, location: { latitude: 9.5 } }),
    )
    expect(JSON.stringify(parsed)).not.toMatch(/9\.51|74\.49|latitude|longitude|accuracy|distance|location/i)
    expect(Object.keys(parsed).sort()).toEqual([
      'autoTime', 'bootCount', 'capturedAt', 'elapsedMs', 'id', 'kind', 'mocked', 'otherProjectId', 'place', 'radiusM', 'status',
    ])
  })

  it('what the phone only claims never refuses the reading', () => {
    const parsed = VisitFixSchema.parse(
      fix({ radiusM: 5, otherProjectId: 'no es un id', mocked: 'sí', elapsedMs: -4, bootCount: 1.5, autoTime: {} }),
    )
    expect(parsed).toMatchObject({
      radiusM: null, otherProjectId: null, mocked: null, elapsedMs: null, bootCount: null, autoTime: null,
    })
    // And the radius bounds are 100 to 2000.
    expect(VisitFixSchema.parse(fix({ radiusM: 100 })).radiusM).toBe(100)
    expect(VisitFixSchema.parse(fix({ radiusM: 2000 })).radiusM).toBe(2000)
    expect(VisitFixSchema.parse(fix({ radiusM: 2001 })).radiusM).toBeNull()
  })

  it('the id of another farm travels only as an id', () => {
    expect(VisitFixSchema.parse(fix({ place: PlaceStatus.OTHER_FARM, otherProjectId: OTHER })).otherProjectId).toBe(OTHER)
  })
})

describe('VisitFixesRequestSchema', () => {
  it('more than 50 readings are refused, 50 are not', () => {
    const many = (n: number) => ({ fixes: Array.from({ length: n }, () => fix()) })
    expect(VisitFixesRequestSchema.safeParse(many(50)).success).toBe(true)
    const refused = VisitFixesRequestSchema.safeParse(many(51))
    expect(refused.success).toBe(false)
    expect(refused.error?.issues[0]?.message).toBe('Datos inválidos.')
    expect(VisitFixesRequestSchema.safeParse({ fixes: [] }).success).toBe(false)
  })

  it('an element that is not a reading does not refuse the batch: the handler reads them one by one', () => {
    expect(VisitFixesRequestSchema.safeParse({ fixes: [fix(), 'x', null, { kind: 3 }] }).success).toBe(true)
  })

  it('a wrong clock is not a reason to refuse: it is left out', () => {
    expect(VisitFixesRequestSchema.parse({ fixes: [fix()], clientNow: 'ayer' }).clientNow).toBeUndefined()
    expect(VisitFixesRequestSchema.parse({ fixes: [fix()] }).clientNow).toBeUndefined()
    expect(VisitFixesRequestSchema.parse({ fixes: [fix()], clientNow: '2026-12-02T10:00:00Z' }).clientNow).toBe('2026-12-02T10:00:00Z')
  })
})

describe('VisitOpenRequestSchema', () => {
  it('a platform outside the three is refused', () => {
    for (const platform of [ClientPlatform.ANDROID, ClientPlatform.IOS, ClientPlatform.WEB]) {
      expect(VisitOpenRequestSchema.safeParse(open({ platform })).success).toBe(true)
    }
    expect(VisitOpenRequestSchema.safeParse(open({ platform: 'windows' })).success).toBe(false)
    expect(VisitOpenRequestSchema.safeParse(open({ platform: undefined })).success).toBe(false)
  })

  it('the ids of the visit and its farm must be ids', () => {
    expect(VisitOpenRequestSchema.safeParse(open({ id: 'x' })).success).toBe(false)
    expect(VisitOpenRequestSchema.safeParse(open({ projectId: '9.5,-74.5' })).success).toBe(false)
    expect(VisitOpenRequestSchema.safeParse(open({ openedAt: 'ayer' })).success).toBe(false)
  })

  it('the phone id, the version and the clock never refuse the visit', () => {
    const parsed = VisitOpenRequestSchema.parse(open({ deviceId: { lat: 9.5 }, appVersion: '9.51,-74.49', clientNow: 12 }))
    expect(parsed).toMatchObject({ deviceId: undefined, appVersion: undefined, clientNow: undefined })
    const missing = VisitOpenRequestSchema.parse({ id: ID, projectId: OTHER, openedAt: '2026-12-02T10:00:00Z', platform: 'ios' })
    expect(missing.deviceId).toBeUndefined()
    // A version has the shape the database keeps.
    for (const appVersion of ['1.2', '1.2.3', '1.2.3-beta.2', '1.2.3+45', '1.2.3.4']) {
      expect(VisitOpenRequestSchema.parse(open({ appVersion })).appVersion).toBe(appVersion)
    }
    for (const appVersion of ['1', '9.51-74.49', '', 'v1.2', `1.${'0'.repeat(40)}`]) {
      expect(VisitOpenRequestSchema.parse(open({ appVersion })).appVersion).toBeUndefined()
    }
  })

  it('a request carrying a position keeps none of it', () => {
    const parsed = VisitOpenRequestSchema.parse(open({ latitude: 9.51, longitude: -74.49, accuracyM: 8, location: { lat: 1 } }))
    expect(JSON.stringify(parsed)).not.toMatch(/9\.51|74\.49|latitude|longitude|accuracy|location/i)
  })
})

describe('VisitCloseRequestSchema', () => {
  it('tolerates a wrong clock and a time that cannot be read: the database uses its own now', () => {
    expect(VisitCloseRequestSchema.parse({ closedAt: 'ayer' }).closedAt).toBeUndefined()
    expect(VisitCloseRequestSchema.parse({}).closedAt).toBeUndefined()
    expect(VisitCloseRequestSchema.parse({ closedAt: '2026-12-02T10:00:00Z', clientNow: 'x', latitude: 9.5 })).toEqual({
      closedAt: '2026-12-02T10:00:00Z',
      clientNow: undefined,
    })
  })
})
