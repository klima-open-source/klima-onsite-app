/**
 * The phone's position for the farm-entry record: asked for only after
 * «Antes de empezar», read once at a time, and never held past the reading.
 */
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import Geolocation from 'react-native-geolocation-service';
import {
  askBackgroundLocationAccess,
  askLocationAccess,
  backgroundAskOpensSettings,
  canWatchInBackground,
  currentReading,
  hasLocationAccess,
  openAppSettings,
  READING_DEADLINE_MS,
} from '../../src/platform/location';

jest.mock('react-native-geolocation-service', () => ({
  __esModule: true,
  default: {
    requestAuthorization: jest.fn(),
    getCurrentPosition: jest.fn(),
  },
}));

const requestAuthorization = Geolocation.requestAuthorization as jest.Mock;
const getCurrentPosition = Geolocation.getCurrentPosition as jest.Mock;

const FINE = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
const COARSE = PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION;
const GRANTED = PermissionsAndroid.RESULTS.GRANTED;
const DENIED = PermissionsAndroid.RESULTS.DENIED;
const NEVER = PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;

function onPlatform(os: 'android' | 'ios'): void {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
}

let check: jest.SpyInstance;
let requestMultiple: jest.SpyInstance;
let request: jest.SpyInstance;

function onAndroidVersion(version: number): void {
  Object.defineProperty(Platform, 'Version', {
    configurable: true,
    get: () => version,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  check = jest.spyOn(PermissionsAndroid, 'check');
  requestMultiple = jest.spyOn(PermissionsAndroid, 'requestMultiple');
  request = jest.spyOn(PermissionsAndroid, 'request');
});

afterEach(() => {
  check.mockRestore();
  requestMultiple.mockRestore();
  request.mockRestore();
  onPlatform('ios');
});

describe('«all the time»', () => {
  const BACKGROUND = PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION;

  it('Android 10+ asks for it on its own; below, the permission while in use already is it', async () => {
    onPlatform('android');
    onAndroidVersion(30);
    request.mockResolvedValue(GRANTED);
    expect(await askBackgroundLocationAccess()).toBe(true);
    expect(request).toHaveBeenCalledWith(BACKGROUND);
    request.mockResolvedValue(DENIED);
    expect(await askBackgroundLocationAccess()).toBe(false);

    request.mockClear();
    onAndroidVersion(28);
    expect(await askBackgroundLocationAccess()).toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('the system can watch geofences only with the precise position and, from Android 10, «all the time» — checked, never asked', async () => {
    onPlatform('android');
    const BACKGROUND_ = PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION;
    for (const [version, fine, background, expected] of [
      [30, true, true, true],
      [30, true, false, false],
      [30, false, true, false],
      [28, true, false, true],
    ] as const) {
      onAndroidVersion(version);
      check.mockImplementation(async (permission: string) =>
        permission === FINE ? fine : permission === BACKGROUND_ ? background : false,
      );
      expect([version, fine, background, await canWatchInBackground()]).toEqual([
        version,
        fine,
        background,
        expected,
      ]);
    }
    expect(request).not.toHaveBeenCalled();
    onPlatform('ios');
    expect(await canWatchInBackground()).toBe(false);
  });

  it('«all the time» is a settings page from Android 11', () => {
    onPlatform('android');
    onAndroidVersion(30);
    expect(backgroundAskOpensSettings()).toBe(true);
    onAndroidVersion(29);
    expect(backgroundAskOpensSettings()).toBe(false);
    onPlatform('ios');
    expect(backgroundAskOpensSettings()).toBe(false);
  });

  it('iOS asks for «always»; a failure is a no', async () => {
    onPlatform('ios');
    requestAuthorization.mockResolvedValue('granted');
    expect(await askBackgroundLocationAccess()).toBe(true);
    expect(requestAuthorization).toHaveBeenCalledWith('always');
    requestAuthorization.mockRejectedValue(new Error('x'));
    expect(await askBackgroundLocationAccess()).toBe(false);
  });
});

describe('Android', () => {
  beforeEach(() => onPlatform('android'));

  it('checks without asking: precise or approximate both count', async () => {
    for (const [fine, coarse, expected] of [
      [true, false, true],
      [false, true, true],
      [false, false, false],
    ] as const) {
      check.mockImplementation(async (permission: string) =>
        permission === FINE ? fine : coarse,
      );
      expect(await hasLocationAccess()).toBe(expected);
    }
    expect(requestMultiple).not.toHaveBeenCalled();
  });

  it('asks for the position while in use, never in the background', async () => {
    requestMultiple.mockResolvedValue({ [FINE]: GRANTED, [COARSE]: GRANTED });
    expect(await askLocationAccess()).toBe(true);
    expect(requestMultiple).toHaveBeenCalledWith([FINE, COARSE]);

    requestMultiple.mockResolvedValue({ [FINE]: DENIED, [COARSE]: GRANTED });
    expect(await askLocationAccess()).toBe(true);

    for (const answer of [DENIED, NEVER]) {
      requestMultiple.mockResolvedValue({ [FINE]: answer, [COARSE]: answer });
      expect(await askLocationAccess()).toBe(false);
    }
  });

  it('a permission module that fails is no access, never a crash', async () => {
    check.mockRejectedValue(new Error('no activity'));
    requestMultiple.mockRejectedValue(new Error('no activity'));
    expect(await hasLocationAccess()).toBe(false);
    expect(await askLocationAccess()).toBe(false);
  });
});

describe('iOS', () => {
  beforeEach(() => onPlatform('ios'));

  it('asks for «when in use»; only «granted» is access', async () => {
    for (const [answer, expected] of [
      ['granted', true],
      ['denied', false],
      ['disabled', false],
      ['restricted', false],
    ] as const) {
      requestAuthorization.mockResolvedValue(answer);
      expect(await askLocationAccess()).toBe(expected);
      expect(await hasLocationAccess()).toBe(expected);
    }
    expect(requestAuthorization).toHaveBeenCalledWith('whenInUse');
    expect(requestAuthorization).not.toHaveBeenCalledWith('always');
  });

  it('a failure is no access', async () => {
    requestAuthorization.mockRejectedValue(new Error('x'));
    expect(await hasLocationAccess()).toBe(false);
  });
});

describe('one reading', () => {
  const NOW = Date.parse('2026-12-02T14:00:00.000Z');

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterEach(() => jest.useRealTimers());

  it('one reading, with its accuracy and when the phone took it, without a dialog to turn the location on', async () => {
    getCurrentPosition.mockImplementation(success =>
      success({
        coords: { latitude: 9.5, longitude: -74.5, accuracy: 12 },
        timestamp: NOW - 5_000,
        mocked: false,
      }),
    );

    expect(await currentReading()).toEqual({
      latitude: 9.5,
      longitude: -74.5,
      accuracyM: 12,
      at: NOW - 5_000,
      mocked: false,
    });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    const options = getCurrentPosition.mock.calls[0][2];
    expect(options).toMatchObject({
      showLocationDialog: false,
      forceRequestLocation: false,
    });
    expect(options.timeout).toBeLessThan(READING_DEADLINE_MS);
  });

  it('a burst’s request: precise, fresh (no older than it says), its own timeout, and its deadline right after', async () => {
    getCurrentPosition.mockImplementation(() => undefined);
    const pending = currentReading({ timeoutMs: 8_000, maximumAgeMs: 0 });
    const options = getCurrentPosition.mock.calls[0][2];
    expect(options).toMatchObject({
      enableHighAccuracy: true,
      timeout: 8_000,
      maximumAge: 0,
      showLocationDialog: false,
      forceRequestLocation: false,
    });
    // The platform never answers: nothing past the request's own time plus a second.
    await jest.advanceTimersByTimeAsync(9_000);
    expect(await pending).toBeNull();
  });

  it('a reading dated after it arrived is dated when it arrived (a clock that runs ahead)', async () => {
    getCurrentPosition.mockImplementation(success =>
      success({
        coords: { latitude: 9.5, longitude: -74.5, accuracy: 12 },
        timestamp: NOW + 60_000,
      }),
    );
    expect((await currentReading())?.at).toBe(NOW);
  });

  it('no accuracy is kept as none', async () => {
    getCurrentPosition.mockImplementation(success =>
      success({ coords: { latitude: 9.5, longitude: -74.5 }, timestamp: NOW }),
    );
    expect((await currentReading())?.accuracyM).toBeNull();
  });

  it('an error, or no answer at all, is no reading', async () => {
    getCurrentPosition.mockImplementation((_, failure) =>
      failure({ code: 3, message: 'timeout' }),
    );
    expect(await currentReading()).toBeNull();

    getCurrentPosition.mockImplementation(() => undefined);
    const pending = currentReading();
    await jest.advanceTimersByTimeAsync(READING_DEADLINE_MS);
    expect(await pending).toBeNull();

    getCurrentPosition.mockImplementation(() => {
      throw new Error('no native module');
    });
    expect(await currentReading()).toBeNull();
  });

  it('an answer after the deadline is dropped', async () => {
    let late: ((position: unknown) => void) | undefined;
    getCurrentPosition.mockImplementation(success => {
      late = success;
    });
    const pending = currentReading();
    await jest.advanceTimersByTimeAsync(READING_DEADLINE_MS);
    late?.({
      coords: { latitude: 9.5, longitude: -74.5, accuracy: 12 },
      timestamp: NOW,
    });
    expect(await pending).toBeNull();
  });
});

describe('the app’s page in the phone’s settings', () => {
  it('opens it as the attendance does (`Linking.openSettings`) and asks for nothing; a failure is a no', async () => {
    const open = jest.spyOn(Linking, 'openSettings');
    open.mockResolvedValueOnce(undefined);
    expect(await openAppSettings()).toBe(true);
    open.mockRejectedValueOnce(new Error('no settings'));
    expect(await openAppSettings()).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(requestMultiple).not.toHaveBeenCalled();
    expect(requestAuthorization).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
