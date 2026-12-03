/**
 * @jest-environment node
 *
 * The record's geofences over the platform: the system's DWELL must land after
 * the tracker's own dwell, or a burst's sighting at the ENTER is never
 * confirmed by it (the DWELL would fire at the same instant it would have to
 * be later than).
 */
import { NativeModules } from 'react-native';
import { GEOFENCE_LOITERING_MS, platformGeofences } from '../../../src/onsite/presence/platform-geofences';
import { ARRIVAL_DWELL_MS } from '../../../src/onsite/presence/tracker';
import { circleId, GeofenceWatch } from '../../../src/platform/geofences';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));
jest.mock('../../../src/platform/location', () => ({
  askBackgroundLocationAccess: jest.fn(),
  backgroundAskOpensSettings: jest.fn(),
  canWatchInBackground: jest.fn(),
}));

afterEach(() => {
  delete (NativeModules as Record<string, unknown>).KlimaGeofence;
});

describe('the loitering delay of the arrival circles', () => {
  it('is a minute above the tracker’s dwell, so the DWELL lands after the dwell a sighting at the ENTER needs', async () => {
    expect(GEOFENCE_LOITERING_MS).toBe(ARRIVAL_DWELL_MS + 60_000);
    const replace = jest.fn(async () => 1);
    (NativeModules as Record<string, unknown>).KlimaGeofence = {
      replace,
      clear: async () => null,
      watchEpoch: async () => 1,
    };
    const circle = {
      id: circleId(GeofenceWatch.ARRIVAL, 'a'),
      latitude: 9.24,
      longitude: -74.75,
      radiusM: 300,
      watch: GeofenceWatch.ARRIVAL,
    };
    await platformGeofences().replace([circle]);
    expect(replace).toHaveBeenCalledWith([circle], GEOFENCE_LOITERING_MS);
  });
});
