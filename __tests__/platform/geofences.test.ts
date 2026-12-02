/**
 * The system's geofences through the app's own module: farms' circles in, the
 * watch epoch back, never a throw out.
 */
import { NativeModules } from 'react-native';
import {
  circleId,
  clearGeofences,
  currentWatchEpoch,
  geofencesAvailable,
  GeofenceWatch,
  replaceGeofences,
} from '../../src/platform/geofences';

const CIRCLE = {
  id: circleId(GeofenceWatch.ARRIVAL, 'a'),
  latitude: 9.24,
  longitude: -74.75,
  radiusM: 300,
  watch: GeofenceWatch.ARRIVAL,
};

afterEach(() => {
  delete (NativeModules as Record<string, unknown>).KlimaGeofence;
});

function install(module: Record<string, unknown>) {
  (NativeModules as Record<string, unknown>).KlimaGeofence = module;
}

describe('without the module (iOS today, Android without the background build)', () => {
  it('is not available, and nothing is attempted', async () => {
    expect(geofencesAvailable()).toBe(false);
    expect(await replaceGeofences([CIRCLE], 120_000)).toBeNull();
    expect(await clearGeofences()).toBe(false);
    expect(await currentWatchEpoch()).toBeNull();
  });
});

describe('with the module (Android)', () => {
  it('hands the circles and the dwell over, answers with the watch epoch, and removes them all', async () => {
    const replace = jest.fn(async () => 7);
    const clear = jest.fn(async () => null);
    install({ replace, clear, watchEpoch: async () => 7 });
    expect(geofencesAvailable()).toBe(true);
    expect(await replaceGeofences([CIRCLE], 120_000)).toBe(7);
    expect(replace).toHaveBeenCalledWith([CIRCLE], 120_000);
    expect(await currentWatchEpoch()).toBe(7);
    expect(await clearGeofences()).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('a plan during which a transition was delivered answers no epoch: nothing is confirmed under it', async () => {
    install({ replace: async () => null, clear: async () => null, watchEpoch: async () => 4 });
    expect(await replaceGeofences([CIRCLE], 120_000)).toBeNull();
  });

  it('a process that has not registered the circles itself has no trusted epoch', async () => {
    install({ replace: async () => 3, clear: async () => null, watchEpoch: async () => null });
    expect(await currentWatchEpoch()).toBeNull();
  });

  it('a refusal of the system (no permission, no Play services) is no epoch, never a throw', async () => {
    install({
      replace: async () => {
        throw new Error('GEOFENCE_SYSTEM');
      },
      clear: async () => {
        throw new Error('GEOFENCE_SYSTEM');
      },
      watchEpoch: async () => 'x',
    });
    expect(await replaceGeofences([CIRCLE], 120_000)).toBeNull();
    expect(await clearGeofences()).toBe(false);
    expect(await currentWatchEpoch()).toBeNull();
  });

  it('calls reach the module one after another, never overlapping', async () => {
    const order: string[] = [];
    let release: (() => void) | undefined;
    install({
      replace: () =>
        new Promise<number>(resolve => {
          order.push('replace starts');
          release = () => {
            order.push('replace ends');
            resolve(1);
          };
        }),
      clear: async () => {
        order.push('clear');
        return null;
      },
      watchEpoch: async () => 1,
    });
    const first = replaceGeofences([CIRCLE], 120_000);
    const second = clearGeofences();
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    expect(order).toEqual(['replace starts']);
    release?.();
    await Promise.all([first, second]);
    expect(order).toEqual(['replace starts', 'replace ends', 'clear']);
  });

  it('a module without all three calls is no module', () => {
    install({ replace: async () => 1, clear: async () => null });
    expect(geofencesAvailable()).toBe(false);
  });
});
