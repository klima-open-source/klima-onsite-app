/**
 * The system's geofences through the app's own module: farms' circles in,
 * never a throw out.
 */
import { NativeModules } from 'react-native';
import {
  clearGeofences,
  geofencesAvailable,
  replaceGeofences,
} from '../../src/platform/geofences';

const CIRCLE = {
  farmId: 'a',
  latitude: 9.24,
  longitude: -74.75,
  radiusM: 300,
  watch: 'arrival',
};

afterEach(() => {
  delete (NativeModules as Record<string, unknown>).KlimaGeofence;
});

describe('without the module (iOS today)', () => {
  it('is not available, and nothing is attempted', async () => {
    expect(geofencesAvailable()).toBe(false);
    expect(await replaceGeofences([CIRCLE], 120_000)).toBe(false);
    expect(await clearGeofences()).toBe(false);
  });
});

describe('with the module (Android)', () => {
  function install(module: Record<string, unknown>) {
    (NativeModules as Record<string, unknown>).KlimaGeofence = module;
  }

  it('hands the circles and the dwell over, and removes them all', async () => {
    const replace = jest.fn(async () => null);
    const clear = jest.fn(async () => null);
    install({ replace, clear });
    expect(geofencesAvailable()).toBe(true);
    expect(await replaceGeofences([CIRCLE], 120_000)).toBe(true);
    expect(replace).toHaveBeenCalledWith([CIRCLE], 120_000);
    expect(await clearGeofences()).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('a refusal of the system (no permission, no Play services) is false, never a throw', async () => {
    install({
      replace: async () => {
        throw new Error('GEOFENCE_SYSTEM');
      },
      clear: async () => {
        throw new Error('GEOFENCE_SYSTEM');
      },
    });
    expect(await replaceGeofences([CIRCLE], 120_000)).toBe(false);
    expect(await clearGeofences()).toBe(false);
  });

  it('a module without both calls is no module', () => {
    install({ replace: async () => null });
    expect(geofencesAvailable()).toBe(false);
  });
});
