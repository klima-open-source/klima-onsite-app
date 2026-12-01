/**
 * @jest-environment node
 */
import { PermissionsAndroid, Platform } from 'react-native';
import Geolocation from 'react-native-geolocation-service';
import { locationService } from '../../src/facial/services/LocationService';

jest.mock('react-native-geolocation-service', () => ({
  __esModule: true,
  default: {
    watchPosition: jest.fn(),
    clearWatch: jest.fn(),
    getCurrentPosition: jest.fn(),
    requestAuthorization: jest.fn(),
  },
}));
jest.mock('../../src/facial/utils/timeIntegrity', () => ({
  getClockAnchor: jest.fn(),
}));

const watchPosition = Geolocation.watchPosition as jest.Mock;
const clearWatch = Geolocation.clearWatch as jest.Mock;

function deferredBoolean() {
  let resolve: (value: boolean) => void = () => undefined;
  const promise = new Promise<boolean>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  watchPosition.mockReturnValue(7);
  locationService.stopWatch();
  clearWatch.mockClear();
});

describe('LocationService watch', () => {
  it('a stop that arrives while the permission is being checked is not undone by the late start', async () => {
    const check = deferredBoolean();
    jest.spyOn(PermissionsAndroid, 'check').mockReturnValue(check.promise);

    const starting = locationService.startWatch();
    locationService.stopWatch(); // the gate unmounted meanwhile
    check.resolve(true);
    await starting;

    expect(watchPosition).not.toHaveBeenCalled();
  });

  it('two starts at once hold one watch, and a stop clears it', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);

    await Promise.all([
      locationService.startWatch(),
      locationService.startWatch(),
    ]);
    expect(watchPosition).toHaveBeenCalledTimes(1);

    locationService.stopWatch();
    expect(clearWatch).toHaveBeenCalledWith(7);
  });

  it('a start after a stop starts again', async () => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    await locationService.startWatch();
    locationService.stopWatch();
    await locationService.startWatch();
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });
});
