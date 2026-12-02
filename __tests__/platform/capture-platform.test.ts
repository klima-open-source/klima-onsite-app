/**
 * @jest-environment node
 *
 * The phone's side of a capture: asking for the camera or the microphone at
 * the tap, holding the screen on while recording, and how much room is left.
 */
import { Platform } from 'react-native';
import { CaptureDevice, mayUse } from '../../src/platform/capture-permissions';
import { freeBytes } from '../../src/platform/free-space';
import { keepScreenOn } from '../../src/platform/screen-awake';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

interface CameraFake {
  __setPermission(kind: string, status: string, afterAsking?: string): void;
  __asked(kind: string): number;
  __reset(): void;
}
interface KeepAwakeFake {
  __isOn(): boolean;
  __calls(): string[];
  __failNext(): void;
  __reset(): void;
}
const camera: CameraFake = require('react-native-vision-camera');
const keepAwake: KeepAwakeFake = require('@sayem314/react-native-keep-awake');

beforeEach(() => {
  camera.__reset();
  keepAwake.__reset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('mayUse', () => {
  it.each([CaptureDevice.CAMERA, CaptureDevice.MICROPHONE])(
    '%s: granted is used at once, without asking',
    async device => {
      expect(await mayUse(device)).toBe(true);
      expect(camera.__asked(device)).toBe(0);
    },
  );

  it.each([CaptureDevice.CAMERA, CaptureDevice.MICROPHONE])(
    '%s: never asked → the system dialog, and its answer',
    async device => {
      camera.__setPermission(device, 'not-determined', 'granted');
      expect(await mayUse(device)).toBe(true);
      camera.__setPermission(device, 'not-determined', 'denied');
      expect(await mayUse(device)).toBe(false);
      expect(camera.__asked(device)).toBe(2);
    },
  );

  it('iOS: a denial is not asked again (the dialog would not show); the person goes to Settings', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    camera.__setPermission('microphone', 'denied', 'granted');
    expect(await mayUse(CaptureDevice.MICROPHONE)).toBe(false);
    expect(camera.__asked('microphone')).toBe(0);
  });

  it('Android: "denied" before anyone asked still shows the dialog', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    camera.__setPermission('microphone', 'denied', 'granted');
    expect(await mayUse(CaptureDevice.MICROPHONE)).toBe(true);
    expect(camera.__asked('microphone')).toBe(1);
  });

  it('restricted (parental controls, a managed phone) is never asked', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    camera.__setPermission('camera', 'restricted', 'granted');
    expect(await mayUse(CaptureDevice.CAMERA)).toBe(false);
    expect(camera.__asked('camera')).toBe(0);
  });
});

describe('keepScreenOn', () => {
  it('holds the screen on and lets it go', () => {
    keepScreenOn(true);
    expect(keepAwake.__isOn()).toBe(true);
    keepScreenOn(false);
    expect(keepAwake.__isOn()).toBe(false);
    expect(keepAwake.__calls()).toEqual(['activate', 'deactivate']);
  });

  it('never throws: a missing native module must not stop a recording', () => {
    keepAwake.__failNext();
    expect(() => keepScreenOn(true)).not.toThrow();
  });

  it('a build without the native module: importing never crashes (the app, attendance included, still opens); the screen may sleep, said once in the log', () => {
    jest.isolateModules(() => {
      jest.doMock('@sayem314/react-native-keep-awake', () => {
        // What the library does at import when its TurboModule is missing.
        throw new Error(
          "TurboModuleRegistry.getEnforcing(...): 'ReactNativeKCKeepAwake' could not be found.",
        );
      });
      const { logger } = require('~/core/logger');
      jest.mocked(logger.error).mockClear();
      let awake: typeof import('../../src/platform/screen-awake') | undefined;
      expect(() => {
        awake = require('../../src/platform/screen-awake');
        // The recorder imports it too: still nothing loaded at import.
        require('../../src/onsite/report/recorder');
      }).not.toThrow();
      expect(logger.error).not.toHaveBeenCalled();

      expect(() => awake?.keepScreenOn(true)).not.toThrow();
      expect(() => awake?.keepScreenOn(false)).not.toThrow();
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(jest.mocked(logger.error).mock.calls[0][1]).toMatchObject({
        message:
          'Este teléfono no tiene el módulo para mantener la pantalla encendida: puede apagarse mientras graba.',
      });
    });
  });
});

describe('freeBytes', () => {
  const RNFS: {
    getFSInfo: () => Promise<unknown>;
  } = require('react-native-fs');

  it('the free space the phone reports', async () => {
    jest
      .spyOn(RNFS, 'getFSInfo')
      .mockResolvedValue({ totalSpace: 100, freeSpace: 42 });
    expect(await freeBytes()).toBe(42);
  });

  it('null when the phone cannot tell, or does not answer in time', async () => {
    expect(await freeBytes()).toBeNull(); // the Jest mock refuses
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      jest
        .spyOn(RNFS, 'getFSInfo')
        .mockReturnValue(new Promise(() => undefined));
      let answer: number | null | undefined;
      freeBytes().then(value => {
        answer = value;
      });
      await jest.advanceTimersByTimeAsync(2_000);
      expect(answer).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
