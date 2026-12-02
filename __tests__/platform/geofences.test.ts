/**
 * The system's geofences through the app's own module: farms' circles in,
 * never a throw out.
 */
import { NativeModules } from 'react-native';
import {
  clearGeofences,
  geofencesAvailable,
  GeofenceWatch,
  replaceGeofences,
} from '../../src/platform/geofences';

const CIRCLE = {
  farmId: 'a',
  latitude: 9.24,
  longitude: -74.75,
  radiusM: 300,
  watch: GeofenceWatch.ARRIVAL,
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

  it('calls reach the module one after another, never overlapping', async () => {
    const order: string[] = [];
    let release: (() => void) | undefined;
    install({
      replace: () =>
        new Promise<null>(resolve => {
          order.push('replace starts');
          release = () => {
            order.push('replace ends');
            resolve(null);
          };
        }),
      clear: async () => {
        order.push('clear');
        return null;
      },
    });
    const first = replaceGeofences([CIRCLE], 120_000);
    const second = clearGeofences();
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['replace starts']);
    release?.();
    await Promise.all([first, second]);
    expect(order).toEqual(['replace starts', 'replace ends', 'clear']);
  });

  it('a module without both calls is no module', () => {
    install({ replace: async () => null });
    expect(geofencesAvailable()).toBe(false);
  });
});
