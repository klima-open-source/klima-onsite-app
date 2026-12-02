/**
 * @jest-environment node
 */
import type { PresenceFarm } from '~/features/visits/presence';
import { presenceOf } from '~/features/visits/presence';
import { OM_MAX_ACCURACY_M } from '~/features/visits/rules';
import { FixStatus, PlaceStatus } from '~/features/visits/types';
import { geofencePlan } from '../../../src/onsite/presence/geofence-plan';
import { GeofenceWatch } from '../../../src/platform/geofences';
import { EMPTY_TRACKER, FarmPhase } from '../../../src/onsite/presence/tracker';
import type { TrackerState } from '../../../src/onsite/presence/tracker';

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
  return {
    lastFixAt: 1,
    farms: Object.fromEntries(
      ids.map(id => [id, { phase: FarmPhase.INSIDE, since: 0, lastSeenAt: 0 }]),
    ),
  };
}

describe('the geofence plan', () => {
  it('watches the nearest farms for an arrival, with their own radius', () => {
    const farms = [farm('far', 9000), farm('near', 100, 450), farm('mid', 3000)];
    expect(geofencePlan(farms, EMPTY_TRACKER, HERE, 2)).toEqual([
      { farmId: 'mid', ...north(3000), radiusM: 300, watch: GeofenceWatch.ARRIVAL },
      {
        farmId: 'near',
        ...north(100),
        radiusM: 450,
        watch: GeofenceWatch.ARRIVAL,
      },
    ]);
  });

  it('an entered farm is watched for a departure, past the band and the accuracy cap, and always keeps its place', () => {
    const farms = [farm('a', 9000), farm('b', 100), farm('c', 200)];
    const plan = geofencePlan(farms, inside('a'), HERE, 2);
    expect(plan.map(region => [region.farmId, region.watch, region.radiusM])).toEqual([
      ['a', GeofenceWatch.DEPARTURE, 300 + 250 + 500],
      ['b', GeofenceWatch.ARRIVAL, 300],
    ]);
  });

  it('when the system says the phone left a departure circle, any usable reading is far to presenceOf', () => {
    const target = farm('a', 0);
    const [region] = geofencePlan([target], inside('a'), HERE, 1);
    // A reading just past the circle, with every accuracy up to the cap but the cap itself.
    for (const accuracyM of [0, 10, 100, 250, OM_MAX_ACCURACY_M - 0.01]) {
      const fact = presenceOf(
        {
          status: FixStatus.OK,
          ...north(region.radiusM + 0.01),
          accuracyM,
        },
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
    expect(fromSouth.map(region => region.farmId)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('holds no position of the phone: only farms’ points', () => {
    const phone = north(1234.5, { latitude: 4.123456, longitude: -73.654321 });
    const plan = geofencePlan([farm('a', 0)], EMPTY_TRACKER, phone, 5);
    expect(JSON.stringify(plan)).not.toContain('4.12');
    expect(JSON.stringify(plan)).not.toContain('73.65');
  });
});
