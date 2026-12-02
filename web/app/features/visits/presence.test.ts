import type { PresenceFarm, PresenceReading } from '~/features/visits/presence'
import { describe, expect, it } from 'vitest'
import { presenceOf } from '~/features/visits/presence'
import { OM_FAR_MARGIN_M } from '~/features/visits/rules'
import { FixStatus, PlaceStatus } from '~/features/visits/types'

// The phone's judgement of where it is, against the farms of its catalog. Each case
// builds a position at an exact distance from a farm's point, so that the borders
// (radius plus accuracy, 250 m more, 500 m of accuracy) are tested where they are.

const EARTH_RADIUS_M = 6_371_000

/** `metres` due north of a point, along the meridian (the haversine of it is exactly that). */
function north(from: { latitude: number; longitude: number }, metres: number) {
  return {
    latitude: from.latitude + ((metres / EARTH_RADIUS_M) * 180) / Math.PI,
    longitude: from.longitude,
  }
}

const HERE = { latitude: 9.5, longitude: -74.5 }
const NEXT_DOOR = north(HERE, 700)

function farm(id: string, code: string, point: { latitude: number; longitude: number } | null, radiusM = 300): PresenceFarm {
  return { id, code, site: point, radiusM }
}

const OWN = farm('own', 'F100', HERE)
const FAR_AWAY = farm('away', 'F900', { latitude: 5, longitude: -70 })

function reading(point: { latitude: number; longitude: number }, accuracyM: number | null = 10): PresenceReading {
  return { status: FixStatus.OK, ...point, accuracyM }
}

function place(r: PresenceReading, farms: PresenceFarm[] = [OWN, FAR_AWAY], visitFarm = 'own') {
  return presenceOf(r, farms, visitFarm)
}

describe('presenceOf', () => {
  it('a reading at radius plus accuracy is on the farm, and far needs 250 m more', () => {
    // r = 300, a = 30: the farm reaches 330 m; the doubtful band 330 – 580 m.
    expect(place(reading(north(HERE, 329.999), 30)).place).toBe(PlaceStatus.ON_FARM)
    expect(place(reading(north(HERE, 330.001), 30)).place).toBe(PlaceStatus.NEAR)
    expect(place(reading(north(HERE, 579.999), 30)).place).toBe(PlaceStatus.NEAR)
    expect(place(reading(north(HERE, 580.001), 30)).place).toBe(PlaceStatus.FAR)
  })

  it('drift at the edge of the farm is not far: 320 m with an accuracy of 30 m is on the farm', () => {
    expect(place(reading(north(HERE, 320), 30))).toEqual({
      place: PlaceStatus.ON_FARM,
      otherProjectId: null,
      radiusM: 300,
    })
  })

  it('the accuracy widens the farm, so a vaguer reading reaches farther', () => {
    expect(place(reading(north(HERE, 400), 10)).place).toBe(PlaceStatus.NEAR)
    expect(place(reading(north(HERE, 400), 150)).place).toBe(PlaceStatus.ON_FARM)
  })

  it('a reading vaguer than 500 m is unknown, never far', () => {
    const far = north(HERE, 5000)
    expect(place(reading(far, 500.001))).toEqual({ place: PlaceStatus.UNKNOWN, otherProjectId: null, radiusM: null })
    expect(place(reading(far, 5000)).place).toBe(PlaceStatus.UNKNOWN)
    // Exactly 500 is still a reading; with it, 5 km away is far, and a position on the farm is on it.
    expect(place(reading(far, 500)).place).toBe(PlaceStatus.FAR)
    expect(place(reading(HERE, 500)).place).toBe(PlaceStatus.ON_FARM)
  })

  it('a missing, negative or impossible accuracy is unknown', () => {
    for (const accuracy of [null, -1, -0.001, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(place(reading(HERE, accuracy)).place).toBe(PlaceStatus.UNKNOWN)
    }
    // Zero is a perfect reading, not a missing one.
    expect(place(reading(HERE, 0)).place).toBe(PlaceStatus.ON_FARM)
  })

  it('a hole says why and is never far', () => {
    for (const status of [FixStatus.NO_PERMISSION, FixStatus.GPS_OFF, FixStatus.NO_READING] as const) {
      expect(place({ status })).toEqual({ place: PlaceStatus.UNKNOWN, otherProjectId: null, radiusM: null })
    }
  })

  it('(0, 0) and positions that cannot exist are unknown', () => {
    expect(place(reading({ latitude: 0, longitude: 0 })).place).toBe(PlaceStatus.UNKNOWN)
    expect(place(reading({ latitude: 90.0001, longitude: -74.5 })).place).toBe(PlaceStatus.UNKNOWN)
    expect(place(reading({ latitude: -91, longitude: -74.5 })).place).toBe(PlaceStatus.UNKNOWN)
    expect(place(reading({ latitude: 9.5, longitude: 180.5 })).place).toBe(PlaceStatus.UNKNOWN)
    expect(place(reading({ latitude: 9.5, longitude: -181 })).place).toBe(PlaceStatus.UNKNOWN)
    expect(place(reading({ latitude: Number.NaN, longitude: -74.5 })).place).toBe(PlaceStatus.UNKNOWN)
    expect(place(reading({ latitude: 9.5, longitude: Number.POSITIVE_INFINITY })).place).toBe(PlaceStatus.UNKNOWN)
    // A point on the equator or the meridian alone is a place like any other.
    expect(place(reading({ latitude: 0, longitude: -74.5 }), [farm('own', 'F100', { latitude: 0, longitude: -74.5 })]).place).toBe(PlaceStatus.ON_FARM)
  })

  it('a farm without a point cannot judge, and nothing is far', () => {
    const pointless = farm('own', 'F100', null)
    expect(place(reading(north(HERE, 9000)), [pointless, FAR_AWAY])).toEqual({
      place: PlaceStatus.FARM_WITHOUT_POINT,
      otherProjectId: null,
      radiusM: null,
    })
    // (0, 0), or a point off the globe, is a missing point too.
    expect(place(reading(HERE), [farm('own', 'F100', { latitude: 0, longitude: 0 })]).place).toBe(PlaceStatus.FARM_WITHOUT_POINT)
    expect(place(reading(HERE), [farm('own', 'F100', { latitude: 95, longitude: 0 })]).place).toBe(PlaceStatus.FARM_WITHOUT_POINT)
    // A farm the catalog does not have (a stale one) is the same.
    expect(place(reading(HERE), [FAR_AWAY]).place).toBe(PlaceStatus.FARM_WITHOUT_POINT)
    // A reading with no use is unknown before it is pointless.
    expect(place({ status: FixStatus.GPS_OFF }, [pointless]).place).toBe(PlaceStatus.UNKNOWN)
  })

  it('two farms on one terrain with overlapping circles: the visit\'s own farm wins, never another', () => {
    // 200 m apart, 300 m radius each: a reading between is inside both circles.
    const neighbour = farm('next', 'F050', north(HERE, 200))
    const between = north(HERE, 120)
    expect(place(reading(between), [OWN, neighbour], 'own').place).toBe(PlaceStatus.ON_FARM)
    // And the visit of the neighbour, from the same spot: also its own.
    expect(place(reading(between), [OWN, neighbour], 'next').place).toBe(PlaceStatus.ON_FARM)
  })

  it('a reading on the farm next door is another farm, with its id, never far', () => {
    const neighbour = farm('next', 'F200', NEXT_DOOR)
    expect(place(reading(NEXT_DOOR), [OWN, neighbour])).toEqual({
      place: PlaceStatus.OTHER_FARM,
      otherProjectId: 'next',
      radiusM: 300,
    })
    // Beyond the neighbour's radius plus accuracy it is not its either.
    expect(place(reading(north(NEXT_DOOR, 600), 30), [OWN, neighbour]).place).toBe(PlaceStatus.FAR)
    expect(place(reading(north(NEXT_DOOR, 329.999), 30), [OWN, neighbour]).place).toBe(PlaceStatus.OTHER_FARM)
  })

  it('another farm is judged before the doubtful band', () => {
    // 450 m from the visit's farm (in its band) but inside the neighbour's circle.
    const neighbour = farm('next', 'F200', north(HERE, 600))
    expect(place(reading(north(HERE, 450)), [OWN, neighbour]).place).toBe(PlaceStatus.OTHER_FARM)
    expect(place(reading(north(HERE, 450)), [OWN]).place).toBe(PlaceStatus.NEAR)
  })

  it('the nearest other farm wins, and a tie goes to the lower code', () => {
    const nearer = farm('b', 'F300', north(HERE, 800))
    const farther = farm('a', 'F100X', north(HERE, 1000))
    const spot = north(HERE, 790)
    expect(place(reading(spot), [OWN, farther, nearer]).otherProjectId).toBe('b')

    // Two farms at one point (a shared terrain): the same distance, the lower code.
    const first = farm('z1', 'A001', NEXT_DOOR)
    const second = farm('a1', 'A002', NEXT_DOOR)
    expect(place(reading(NEXT_DOOR), [OWN, second, first]).otherProjectId).toBe('z1')
    expect(place(reading(NEXT_DOOR), [OWN, first, second]).otherProjectId).toBe('z1')
    // The same code (it should not happen) falls back to the id, so the answer is stable.
    const twin1 = farm('m1', 'A003', NEXT_DOOR)
    const twin2 = farm('m2', 'A003', NEXT_DOOR)
    expect(place(reading(NEXT_DOOR), [OWN, twin2, twin1]).otherProjectId).toBe('m1')
  })

  it('a reading exactly on the edge of another farm\'s band (r\' + a + 250) is near it, inclusive', () => {
    const neighbour = farm('next', 'F200', NEXT_DOOR, 400)
    const spot = north(NEXT_DOOR, 700)
    const farms = [OWN, neighbour]
    // The smallest accuracy that still reaches the spot: a distance cannot be written down to the bit, so the
    // edge is found, and the answer is checked on both of its sides.
    let [fails, reaches] = [0, 500]
    while (reaches - fails > 1e-9) {
      const middle = (fails + reaches) / 2
      if (place(reading(spot, middle), farms).place === PlaceStatus.NEAR) reaches = middle
      else fails = middle
    }
    expect(reaches).toBeCloseTo(700 - 400 - OM_FAR_MARGIN_M, 4)
    expect(place(reading(spot, reaches), farms)).toEqual({ place: PlaceStatus.NEAR, otherProjectId: 'next', radiusM: 400 })
    expect(place(reading(spot, fails), farms).place).toBe(PlaceStatus.FAR)
    expect(place(reading(spot, fails), farms).otherProjectId).toBeNull()
  })

  it('two other farms in the band at different distances: the nearer one is named, whatever the order or the codes', () => {
    // The reading is 1330 m from the visit's farm (far), 330 m from `nearer` and 420 m from `farther`: past both
    // radii of 300 m, inside both bands. `farther` has the lower code, so only the distance can pick `nearer`.
    const nearer = farm('n', 'F900', north(HERE, 1000))
    const farther = farm('f', 'F100X', north(HERE, 1750))
    const spot = north(HERE, 1330)
    const expected = { place: PlaceStatus.NEAR, otherProjectId: 'n', radiusM: 300 }
    expect(place(reading(spot, 0), [OWN, farther, nearer])).toEqual(expected)
    expect(place(reading(spot, 0), [OWN, nearer, farther])).toEqual(expected)
  })

  it('farms with no point, or at (0, 0), are never another farm', () => {
    const farms = [OWN, farm('x', 'F001', null), farm('y', 'F002', { latitude: 0, longitude: 0 })]
    expect(place(reading(north(HERE, 5000)), farms).place).toBe(PlaceStatus.FAR)
    // Right on top of a farm at (0, 0), which is how a missing point looks, is no farm at all.
    expect(place(reading({ latitude: 0.001, longitude: 0.001 }, 10), farms).place).toBe(PlaceStatus.FAR)
    expect(place(reading({ latitude: 0.001, longitude: 0.001 }, 10), [farm('own', 'F100', { latitude: 0, longitude: 0 })]).place)
      .toBe(PlaceStatus.FARM_WITHOUT_POINT)
  })

  it('a visit farm without a point is judged before another farm: nothing is another farm for it', () => {
    const neighbour = farm('next', 'F200', NEXT_DOOR)
    expect(place(reading(NEXT_DOOR), [farm('own', 'F100', null), neighbour])).toEqual({
      place: PlaceStatus.FARM_WITHOUT_POINT,
      otherProjectId: null,
      radiusM: null,
    })
  })

  it('near another farm is near, naming it and its radius; near both, the visit\'s own wins', () => {
    const neighbour = farm('next', 'F200', NEXT_DOOR, 400)
    // 1200 m from the visit's farm (far) and 500 m from the neighbour: past its 400 + 10, inside its 250 m band.
    const spot = north(NEXT_DOOR, 500)
    expect(place(reading(spot), [OWN, neighbour])).toEqual({
      place: PlaceStatus.NEAR,
      otherProjectId: 'next',
      radiusM: 400,
    })
    // Beyond the neighbour's band too: far, with the visit's farm's radius.
    expect(place(reading(north(NEXT_DOOR, 700)), [OWN, neighbour])).toEqual({
      place: PlaceStatus.FAR,
      otherProjectId: null,
      radiusM: 300,
    })
    // In the band of both: the visit's own, and no other id.
    const closeNeighbour = farm('close', 'F150', north(HERE, 900))
    expect(place(reading(north(HERE, 450)), [OWN, closeNeighbour])).toEqual({
      place: PlaceStatus.NEAR,
      otherProjectId: null,
      radiusM: 300,
    })
    // In the band of two others: the nearest, then the lower code, then the lower id.
    const a = farm('a', 'F300', north(NEXT_DOOR, 900))
    const b = farm('b', 'F250', north(NEXT_DOOR, 900))
    expect(place(reading(north(NEXT_DOOR, 1300)), [OWN, a, b]).otherProjectId).toBe('b')
  })

  it('a distance that is not a number never makes another farm: antipodal points are far', () => {
    // The haversine of this pair comes out at 1.0000000000000002, past what the clamp allows: the distance must still be a number, far, and no farm.
    const here = { latitude: 78.6, longitude: 1 }
    const opposite = { latitude: -78.6, longitude: -179 }
    expect(place(reading(opposite, 0), [farm('own', 'F100', here)])).toEqual({
      place: PlaceStatus.FAR,
      otherProjectId: null,
      radiusM: 300,
    })
    expect(place(reading(opposite, 0), [OWN, farm('x', 'F200', here)]).place).toBe(PlaceStatus.FAR)
    expect(place(reading(here, 0), [OWN, farm('x', 'F200', opposite)]).place).toBe(PlaceStatus.FAR)
  })

  it('a radius out of bounds is the default one', () => {
    for (const radiusM of [0, 99, 2001, -300, Number.NaN]) {
      const own = farm('own', 'F100', HERE, radiusM)
      expect(place(reading(north(HERE, 299), 0), [own]).place).toBe(PlaceStatus.ON_FARM)
      expect(place(reading(north(HERE, 301), 0), [own]).place).toBe(PlaceStatus.NEAR)
      expect(place(reading(HERE), [own]).radiusM).toBe(300)
    }
    // And the bounds themselves are valid radii.
    expect(place(reading(north(HERE, 99), 0), [farm('own', 'F100', HERE, 100)]).place).toBe(PlaceStatus.ON_FARM)
    expect(place(reading(north(HERE, 1999), 0), [farm('own', 'F100', HERE, 2000)]).radiusM).toBe(2000)
  })

  it('the radius of the farm travels with the fact, and with nothing else of the place', () => {
    const big = farm('own', 'F100', HERE, 1200)
    expect(place(reading(north(HERE, 3000)), [big])).toEqual({
      place: PlaceStatus.FAR,
      otherProjectId: null,
      radiusM: 1200,
    })
  })

  it('distances are great-circle: a degree of longitude is shorter away from the equator', () => {
    // 0.002° of longitude at 9.5° N is ~220 m; at 60° N it is ~111 m.
    const equatorial = farm('own', 'F100', { latitude: 9.5, longitude: -74.5 })
    expect(place(reading({ latitude: 9.5, longitude: -74.498 }, 0), [equatorial]).place).toBe(PlaceStatus.ON_FARM)
    const high = farm('own', 'F100', { latitude: 60, longitude: 10 })
    expect(place(reading({ latitude: 60, longitude: 10.006 }, 0), [high]).place).toBe(PlaceStatus.NEAR)
    expect(place(reading({ latitude: 60, longitude: 10.004 }, 0), [high]).place).toBe(PlaceStatus.ON_FARM)
  })

  it('the fact carries no position at all', () => {
    const result = place(reading(north(HERE, 5000)))
    expect(Object.keys(result).sort()).toEqual(['otherProjectId', 'place', 'radiusM'])
  })
})

// Only the phone judges where it is. A server file that imported the function would be one
// that has a person's position to give it, which the server never receives.
const serverFiles = import.meta.glob('../../../server/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

describe('where presence is judged', () => {
  it('no file of the server imports it', () => {
    expect(Object.keys(serverFiles).length).toBeGreaterThan(10)
    const importers = Object.entries(serverFiles)
      .filter(([, source]) => /features\/visits\/presence/.test(source))
      .map(([path]) => path)
    expect(importers).toEqual([])
  })
})
