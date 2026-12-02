/**
 * @jest-environment node
 *
 * FOTO's camera on a 360×760 phone: vision-camera and the resizer are the
 * root mocks (their files are real), react-native-fs is Node's fs over a
 * temporary Documents folder, and the platform's events are told by the test.
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { AppState, BackHandler, Platform, StyleSheet } from 'react-native';
import type { AppStateStatus } from 'react-native';
import { act } from 'react-test-renderer';
import type { ReactTestInstance } from 'react-test-renderer';
import {
  MAX_PHOTOS_PER_REPORT,
  PHOTOS_FULL_LINE,
} from '~/features/reports/media';
import {
  PhotoCaptureScreen,
  SHUTTER_DP,
  TARGET_DP,
} from '../../../src/onsite/report/PhotoCaptureScreen';
import type { CapturedPhoto } from '../../../src/onsite/report/photo';
import { JORNADA_COLORS } from '../../../src/ui/tokens';
import {
  buttonLabels,
  findButton,
  PHONE,
  render,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

let mockFree: number | null = null;
jest.mock('react-native-fs', () => {
  const nodeFs = jest.requireActual('fs');
  const nodeOs = jest.requireActual('os');
  const nodePath = jest.requireActual('path');
  const docs = nodeFs.mkdtempSync(
    nodePath.join(nodeOs.tmpdir(), 'photo-screen-'),
  );
  return {
    DocumentDirectoryPath: docs,
    mkdir: async (dir: string) => {
      nodeFs.mkdirSync(dir, { recursive: true });
    },
    moveFile: async (from: string, to: string) => {
      nodeFs.renameSync(from, to);
    },
    exists: async (file: string) => nodeFs.existsSync(file),
    unlink: async (file: string) => {
      nodeFs.rmSync(file, { recursive: true });
    },
    stat: async (file: string) => {
      const info = nodeFs.statSync(file);
      return { size: info.size, isFile: () => info.isFile() };
    },
    getFSInfo: async () => {
      if (mockFree === null) throw new Error('not available');
      return { totalSpace: 64e9, freeSpace: mockFree };
    },
  };
});

interface CameraFake {
  __setPermission(kind: string, status: string, afterAsking?: string): void;
  __setDevice(device: object | null): void;
  __failTakePhoto(error: object | null): void;
  __photos(): Array<Record<string, unknown>>;
  __mountedCameras(): number;
  __holdInit(value: boolean): void;
  __reset(): void;
}
interface ResizerFake {
  __fail(error: Error | null): void;
  __calls(): unknown[][];
  __reset(): void;
}
const camera: CameraFake = require('react-native-vision-camera');
const resizer: ResizerFake = require('react-native-image-resizer');
const RNFS: { DocumentDirectoryPath: string } = require('react-native-fs');

const appStateHandlers: Array<(state: AppStateStatus) => void> = [];
let backHandlers: Array<() => boolean | null | undefined> = [];
const original = Object.getOwnPropertyDescriptor(AppState, 'currentState');

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) {
      await new Promise(resolve => setImmediate(resolve));
    }
  });
}

async function open(photosSoFar = 0) {
  const onPhoto = jest.fn<void, [CapturedPhoto, Date]>();
  const onClose = jest.fn();
  const tree = render(
    <PhotoCaptureScreen
      photosSoFar={photosSoFar}
      onPhoto={onPhoto}
      onClose={onClose}
    />,
  );
  await settle();
  return { tree, onPhoto, onClose };
}

function cameraNode(tree: ReturnType<typeof render>): ReactTestInstance | null {
  return tree.root.findAll(node => node.type === 'Camera')[0] ?? null;
}

function styleOf(node: ReactTestInstance) {
  return StyleSheet.flatten(node.props.style);
}

const shutter = (tree: ReturnType<typeof render>) =>
  findButton(tree, 'Tomar foto');

async function shoot(tree: ReturnType<typeof render>): Promise<void> {
  await act(async () => {
    await shutter(tree).props.onPress();
  });
  await settle();
}

beforeEach(() => {
  mockFree = null;
  camera.__reset();
  resizer.__reset();
  appStateHandlers.length = 0;
  backHandlers = [];
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
    writable: true,
  });
  jest.mocked(AppState.addEventListener).mockImplementation((_, handler) => {
    appStateHandlers.push(handler);
    return {
      remove: jest.fn(() => {
        const at = appStateHandlers.indexOf(handler);
        if (at >= 0) appStateHandlers.splice(at, 1);
      }),
    };
  });
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation((_, handler) => {
      backHandlers.push(handler);
      return {
        remove: () => {
          backHandlers = backHandlers.filter(each => each !== handler);
        },
      };
    });
  fs.rmSync(path.join(RNFS.DocumentDirectoryPath, 'onsite'), {
    recursive: true,
    force: true,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  if (original) Object.defineProperty(AppState, 'currentState', original);
});

describe('PhotoCaptureScreen', () => {
  it('the back camera, full screen, in the camera palette, with no place asked for', async () => {
    const { tree } = await open(3);

    const view = cameraNode(tree);
    expect(view?.props).toMatchObject({
      device: { position: 'back' },
      isActive: true,
      photo: true,
      enableLocation: false,
    });
    expect(
      styleOf(tree.root.findAll(node => node.type === 'View')[0]),
    ).toMatchObject({
      backgroundColor: JORNADA_COLORS.camaraFondo,
    });
    expect(buttonLabels(tree)).toEqual(['Cancelar', 'Tomar foto']);
    // Words only (the check icon draws a glyph of its own).
    expect(textsOf(tree).filter(text => /\w/.test(text))).toEqual([
      'Cancelar',
      '3',
    ]);
    expect(
      tree.root.findAll(
        node => node.props.accessibilityLabel === '3 fotos guardadas',
      ),
    ).not.toHaveLength(0);
  });

  it('targets a gloved hand can hit: the shutter is 80 dp, «Cancelar» at least 56; inside the safe area', async () => {
    const { tree } = await open();

    expect(SHUTTER_DP).toBe(80);
    expect(styleOf(shutter(tree))).toMatchObject({
      width: SHUTTER_DP,
      height: SHUTTER_DP,
      borderColor: JORNADA_COLORS.camaraTinta,
    });
    expect(
      styleOf(findButton(tree, 'Cancelar')).minHeight,
    ).toBeGreaterThanOrEqual(TARGET_DP);
    const paddings = tree.root
      .findAll(node => node.type === 'View')
      .map(node => styleOf(node))
      .filter(
        style =>
          style.paddingTop !== undefined || style.paddingBottom !== undefined,
      );
    expect(paddings.map(style => style.paddingTop)).toContain(PHONE.insets.top);
    expect(
      paddings.some(
        style => Number(style.paddingBottom) >= PHONE.insets.bottom,
      ),
    ).toBe(true);
  });

  it('a shot goes to the capture folder, out of the camera’s place, shrunk, and back with the time the camera opened', async () => {
    const before = Date.now();
    const { tree, onPhoto } = await open();

    await shoot(tree);

    expect(camera.__photos()).toEqual([
      {
        path: path.join(RNFS.DocumentDirectoryPath, 'onsite', 'tmp'),
        flash: 'off',
        enableShutterSound: false,
      },
    ]);
    expect(onPhoto).toHaveBeenCalledTimes(1);
    const [photo, openedAt] = onPhoto.mock.calls[0];
    expect(photo.tmpPath).toBe(
      path.join(RNFS.DocumentDirectoryPath, 'onsite', 'tmp', photo.mediaId),
    );
    expect(photo.mime).toBe('image/jpeg');
    expect(fs.readFileSync(photo.tmpPath, 'utf8')).toBe('shrunk jpeg');
    expect(openedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(openedAt.getTime()).toBeLessThanOrEqual(Date.now());
    // Only the capture is left: the full-size shot was let go.
    expect(
      fs.readdirSync(path.join(RNFS.DocumentDirectoryPath, 'onsite', 'tmp')),
    ).toEqual([photo.mediaId]);
  });

  it('each shot gets a fresh media id', async () => {
    const { tree, onPhoto } = await open();
    await shoot(tree);
    await shoot(tree);
    const [first, second] = onPhoto.mock.calls.map(([photo]) => photo.mediaId);
    expect(first).not.toBe(second);
  });

  it('the 13th photo is refused with PHOTOS_FULL_LINE: the shutter is off and nothing is taken', async () => {
    const { tree, onPhoto } = await open(MAX_PHOTOS_PER_REPORT);

    expect(textsOf(tree)).toContain(PHOTOS_FULL_LINE);
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await shoot(tree);
    expect(camera.__photos()).toEqual([]);
    expect(onPhoto).not.toHaveBeenCalled();
  });

  it('a denied camera says where to turn it on; «Cancelar» goes back and the report goes on', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    camera.__setPermission('camera', 'denied');
    const { tree, onClose } = await open();

    expect(cameraNode(tree)).toBeNull();
    expect(textsOf(tree)).toContain(
      'Sin permiso para la cámara: abre Ajustes → Klima Onsite → Cámara y actívalo.',
    );
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    act(() => findButton(tree, 'Cancelar').props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a phone without a back camera says so', async () => {
    camera.__setDevice(null);
    const { tree } = await open();
    expect(cameraNode(tree)).toBeNull();
    expect(textsOf(tree)).toContain(
      'Este teléfono no tiene una cámara trasera disponible.',
    );
  });

  it('a camera another screen holds is told, not a crash', async () => {
    const { tree, onPhoto } = await open();
    act(() =>
      cameraNode(tree)?.props.onError({
        code: 'device/camera-already-in-use',
        message: 'in use',
      }),
    );
    expect(textsOf(tree)).toContain(
      'Otra pantalla está usando la cámara. Toca «Cancelar» y vuelve a intentar.',
    );

    camera.__failTakePhoto({
      code: 'system/max-cameras-in-use',
      message: 'max',
    });
    await shoot(tree);
    expect(onPhoto).not.toHaveBeenCalled();
    expect(textsOf(tree)).toContain(
      'Otra pantalla está usando la cámara. Toca «Cancelar» y vuelve a intentar.',
    );
  });

  it('a photo the phone cannot shrink is told in the web’s words, and the camera stays open for another', async () => {
    resizer.__fail(new Error('Unable to resize image.'));
    const { tree, onPhoto } = await open();

    await shoot(tree);

    expect(onPhoto).not.toHaveBeenCalled();
    expect(textsOf(tree)).toContain('No se pudo procesar la foto. Toma otra.');
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('a phone without room says so before the shutter takes anything', async () => {
    mockFree = 1024;
    const { tree, onPhoto } = await open();

    await shoot(tree);

    expect(camera.__photos()).toEqual([]);
    expect(onPhoto).not.toHaveBeenCalled();
    expect(textsOf(tree)).toContain(
      'El teléfono no tiene espacio para la foto. Libera espacio (fotos o videos viejos) y toma otra.',
    );
  });

  it('two taps of a glove take one photo', async () => {
    const { tree, onPhoto } = await open();
    await act(async () => {
      const button = shutter(tree);
      await Promise.all([button.props.onPress(), button.props.onPress()]);
    });
    await settle();
    expect(camera.__photos()).toHaveLength(1);
    expect(onPhoto).toHaveBeenCalledTimes(1);
  });

  it('Android’s back closes it', async () => {
    const { onClose } = await open();
    expect(backHandlers).toHaveLength(1);
    let handled: boolean | null | undefined;
    act(() => {
      handled = backHandlers[0]();
    });
    expect(handled).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the camera runs only with the app on screen, and is let go when the screen goes away', async () => {
    const { tree } = await open();
    expect(camera.__mountedCameras()).toBe(1);

    act(() => appStateHandlers.forEach(handler => handler('background')));
    expect(cameraNode(tree)?.props.isActive).toBe(false);
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    act(() => appStateHandlers.forEach(handler => handler('active')));
    expect(cameraNode(tree)?.props.isActive).toBe(true);

    act(() => tree.unmount());
    expect(camera.__mountedCameras()).toBe(0);
    expect(backHandlers).toEqual([]);
    expect(appStateHandlers).toEqual([]);
  });

  it('back on screen, the shutter waits for the camera to start again: no shot into a session that is not running', async () => {
    const { tree } = await open();
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: false,
    });
    camera.__holdInit(true);

    act(() => appStateHandlers.forEach(handler => handler('background')));
    act(() => appStateHandlers.forEach(handler => handler('active')));

    expect(cameraNode(tree)?.props.isActive).toBe(true);
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    camera.__holdInit(false);
    act(() => cameraNode(tree)?.props.onInitialized());
    expect(shutter(tree).props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('never loads attendance’s face model: nothing of src/facial, tflite or onnx is imported', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '../../../src/onsite/report/PhotoCaptureScreen.tsx'),
      'utf8',
    );
    const imports = [...source.matchAll(/from '([^']+)'/g)].map(m => m[1]);
    expect(
      imports.filter(spec => /facial|tflite|onnx|MLService/.test(spec)),
    ).toEqual([]);
  });
});
