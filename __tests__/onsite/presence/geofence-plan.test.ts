/**
 * @jest-environment node
 */
import type { PresenceFarm } from '~/features/visits/presence';
import { presenceOf } from '~/features/visits/presence';
import { OM_MAX_ACCURACY_M } from '~/features/visits/rules';
import { FixStatus, PlaceStatus } from '~/features/visits/types';
import {
  geofencePlan,
  RANKING_GRID_DEG,
  watchedFarmIds,
} from '../../../src/onsite/presence/geofence-plan';
import {
  EMPTY_TRACKER,
  FarmPhase,
  UNKNOWN_SIGNALS,
} from '../../../src/onsite/presence/tracker';
import type { TrackerState } from '../../../src/onsite/presence/tracker';
import { circleOf, GeofenceWatch } from '../../../src/platform/geofences';

const EARTH_RADIUS_M = 6_371_000;
const HERE = { latitude: 9.5, longitude: -74.5 };

function north(metres: number, from = HERE) {
  return {
    latitude: from.latitude + ((metres / EARTH_RADIUS_M) * 180) / Math.PI,
    longitude: from.longitude,
  };
}

function farm(id: string, metres: number, radiusM = 300): PresenceFarm {
  return { id, code: id, site: north(metres), radiusM };
}

function inside(...ids: string[]): TrackerState {
  const moment = { at: 0, signals: UNKNOWN_SIGNALS };
  return {
    lastFixAt: 1,
    lastFixSignals: null,
    farms: Object.fromEntries(
      ids.map(id => [
        id,
        {
          phase: FarmPhase.INSIDE,
          since: moment,
          lastSeen: moment,
          mockedAny: false,
          watchEpoch: null,
          exited: null,
        },
      ]),
    ),
  };
}

const brief = (plan: ReturnType<typeof geofencePlan>) =>
  plan.map(region => [region.id, region.radiusM]);

describe('the geofence plan', () => {
  it('a farm not entered gets an arrival circle of its radius; the nearest go first', () => {
    const farms = [farm('far', 90_000), farm('near', 100, 450), farm('mid', 3000)];
    expect(brief(geofencePlan(farms, EMPTY_TRACKER, HERE, 2))).toEqual([
      ['arrival:mid', 300],
      ['arrival:near', 450],
    ]);
  });

  it('an entered farm gets an inner circle at its radius and an outer one past the band and the cap, and keeps its place', () => {
    const farms = [farm('a', 90_000), farm('b', 100), farm('c', 200)];
    const plan = geofencePlan(farms, inside('a'), HERE, 3);
    expect(brief(plan)).toEqual([
      ['arrival:b', 300],
      ['inner:a', 300],
      ['outer:a', 300 + 250 + 500],
    ]);
    expect(watchedFarmIds(plan)).toEqual(['a']);
  });

  it('circles, not farms, count against the limit: every farm entered halves how many fit', () => {
    const farms = Array.from({ length: 10 }, (_, i) => farm(`f${i}`, i * 100));
    const ids = farms.map(f => f.id);
    expect(geofencePlan(farms, inside(...ids), HERE, 6)).toHaveLength(6);
    expect(watchedFarmIds(geofencePlan(farms, inside(...ids), HERE, 6))).toHaveLength(3);
    expect(geofencePlan(farms, inside(...ids), HERE, 7)).toHaveLength(6);
    expect(geofencePlan(farms, inside('f0'), HERE, 7)).toHaveLength(7);
  });

  it('every circle id names its farm and what it waits for', () => {
    const plan = geofencePlan([farm('a', 0), farm('b', 10)], inside('a'), HERE, 5);
    for (const region of plan) {
      expect(circleOf(region.id)).toEqual({ farmId: region.farmId, watch: region.watch });
    }
    expect(circleOf('otra cosa')).toBeNull();
    expect(circleOf('volando:a')).toBeNull();
    expect(circleOf('arrival:')).toBeNull();
  });

  it('when the system says the phone left an outer circle, any usable reading is far to presenceOf', () => {
    const target = farm('a', 0);
    const outer = geofencePlan([target], inside('a'), HERE, 2).find(
      region => region.watch === GeofenceWatch.OUTER,
    );
    expect(outer).toBeDefined();
    for (const accuracyM of [0, 10, 100, 250, OM_MAX_ACCURACY_M - 0.01]) {
      const fact = presenceOf(
        { status: FixStatus.OK, ...north((outer?.radiusM ?? 0) + 0.01), accuracyM },
        [target],
        'a',
      );
      expect([accuracyM, fact.place]).toEqual([accuracyM, PlaceStatus.FAR]);
    }
  });

  it('a radius out of bounds is the default one, as presenceOf judges it', () => {
    const plan = geofencePlan([farm('a', 0, 50), farm('b', 10, 5000)], EMPTY_TRACKER, HERE, 5);
    expect(plan.map(region => region.radiusM)).toEqual([300, 300]);
  });

  it('no slots, no farms, or farms without a point: nothing to watch', () => {
    expect(geofencePlan([farm('a', 0)], EMPTY_TRACKER, HERE, 0)).toEqual([]);
    expect(geofencePlan([], EMPTY_TRACKER, HERE, 10)).toEqual([]);
    expect(
      geofencePlan([{ id: 'x', code: 'x', site: null, radiusM: 300 }], EMPTY_TRACKER, HERE, 10),
    ).toEqual([]);
  });

  it('the plan the system keeps does not depend on where the phone is, only on which farms (C3)', () => {
    const farms = [farm('d', 0), farm('b', 1000), farm('c', 2000), farm('a', 3000)];
    const fromSouth = geofencePlan(farms, EMPTY_TRACKER, north(-500), 10);
    const fromNorth = geofencePlan(farms, EMPTY_TRACKER, north(3500), 10);
    expect(fromSouth).toEqual(fromNorth);
    expect(fromSouth.map(region => region.id)).toEqual([
      'arrival:a',
      'arrival:b',
      'arrival:c',
      'arrival:d',
    ]);
  });

  it('the farms are chosen from the reading rounded to the grid: anywhere in one cell gives the same set (M-b)', () => {
    expect(RANKING_GRID_DEG).toBe(0.25);
    // Twelve farms spread over 110 km north-south; only four fit.
    const farms = Array.from({ length: 12 }, (_, i) =>
      farm(`f${String(i).padStart(2, '0')}`, i * 10_000),
    );
    // Two spots about 10 km apart in the same 0.25° cell choose exactly the same farms.
    const cell = { latitude: 9.55, longitude: -74.52 };
    const nearby = { latitude: 9.62, longitude: -74.45 };
    expect(geofencePlan(farms, EMPTY_TRACKER, cell, 4)).toEqual(
      geofencePlan(farms, EMPTY_TRACKER, nearby, 4),
    );
  });

  it('a farm the tracker remembers is never dropped, however many farms crowd the grid point (M2-d)', () => {
    // The reviewer's grid probe: the phone near a corner of its cell (grid point 9.25, -74.75), farm F
    // 4.7 km from it on the far side, and 95 farms within about 5 km of the grid point.
    const phone = { latitude: 9.37, longitude: -74.87 };
    const F: PresenceFarm = { id: 'F', code: 'F', site: { latitude: 9.4, longitude: -74.9 }, radiusM: 300 };
    const cluster = Array.from({ length: 95 }, (_, i) => ({
      id: `c${String(i).padStart(3, '0')}`,
      code: `c${i}`,
      site: { latitude: 9.205 + (i % 10) * 0.01, longitude: -74.795 + Math.floor(i / 10) * 0.01 },
      radiusM: 300,
    }));
    const moment = { at: 0, signals: UNKNOWN_SIGNALS };
    const remembering = (phase: FarmPhase): TrackerState => ({
      lastFixAt: 1,
      lastFixSignals: null,
      farms: {
        F: { phase, since: moment, lastSeen: moment, mockedAny: false, watchEpoch: null, exited: null },
      },
    });
    // Not remembered: the crowd near the grid point wins (the documented coverage cost).
    expect(geofencePlan([F, ...cluster], EMPTY_TRACKER, phone, 90).some(c => c.farmId === 'F')).toBe(false);
    // Arriving or entered: always kept, and the plan still fits the budget.
    for (const phase of [FarmPhase.ARRIVING, FarmPhase.INSIDE]) {
      const plan = geofencePlan([F, ...cluster], remembering(phase), phone, 90);
      expect([phase, plan.some(c => c.farmId === 'F')]).toEqual([phase, true]);
      expect(plan.length).toBeLessThanOrEqual(90);
    }
  });

  it('holds no position of the phone: only farms’ points', () => {
    const phone = north(1234.5, { latitude: 4.123456, longitude: -73.654321 });
    const plan = geofencePlan([farm('a', 0)], EMPTY_TRACKER, phone, 5);
    expect(JSON.stringify(plan)).not.toContain('4.12');
    expect(JSON.stringify(plan)).not.toContain('73.65');
  });
});
