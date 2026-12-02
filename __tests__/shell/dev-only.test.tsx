/**
 * @jest-environment node
 */
import React from 'react';
import { act } from 'react-test-renderer';
import type TestRenderer from 'react-test-renderer';
import {
  flush,
  hasButton,
  press,
  render,
  textsOf,
} from '../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));
jest.mock('../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({
    state: { status: 'signed_out', profile: null },
    signIn: jest.fn(),
    signOut: jest.fn(),
    retryRestore: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../../src/facial/FacialGate', () => ({
  __esModule: true,
  default: (props: { children: React.ReactNode }) => props.children,
}));
jest.mock('../../src/facial/navigation/FacialNavigator', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../src/facial/bridge', () => ({
  ATTENDANCE_BRIDGE_TIMEOUT_MS: 1_500,
  createAttendanceBridge: () => ({
    snapshot: () =>
      Promise.resolve({ profiles: [], currentPersonaId: null, waiting: 0 }),
  }),
}));
// The gallery, counted when its module is loaded: a release build must never load it.
const mockGalleryLoads = jest.fn();
jest.mock('../../src/onsite/dev-gallery/GalleryScreen', () => {
  mockGalleryLoads();
  const { Text } = jest.requireActual('react-native');
  const ReactMock = jest.requireActual('react');
  return {
    GalleryScreen: () => ReactMock.createElement(Text, null, 'GALERIA'),
  };
});

import { DiagnosticsScreen } from '../../src/shell/DiagnosticsScreen';
import { LOGO_TEST_ID } from '../../src/shell/EntryScreen';
import RootNavigator from '../../src/shell/RootNavigator';
import { AttendanceProvider } from '../../src/shell/use-attendance-snapshot';

const globals = globalThis as { __DEV__: boolean };
const wasDev = globals.__DEV__;

afterEach(() => {
  globals.__DEV__ = wasDev;
});

/** The app as it runs with `__DEV__` set to `dev` (every dev-only branch reads it as it draws). */
async function appWith(dev: boolean): Promise<TestRenderer.ReactTestRenderer> {
  globals.__DEV__ = dev;
  const renderer = render(
    <AttendanceProvider>
      <RootNavigator />
    </AttendanceProvider>,
  );
  await flush();
  return renderer;
}

/** What a long press on the logo would call; undefined when there is none. */
function logoLongPress(
  renderer: TestRenderer.ReactTestRenderer,
): (() => void) | undefined {
  return renderer.root.findAll(
    node =>
      node.props.testID === LOGO_TEST_ID &&
      typeof node.props.onLongPress === 'function',
  )[0]?.props.onLongPress;
}

beforeEach(() => {
  mockGalleryLoads.mockClear();
});

describe('development-only screens', () => {
  it('in a release build there is no way to the diagnostics, no gallery row and the gallery is never loaded', async () => {
    const renderer = await appWith(false);
    expect(hasButton(renderer, 'MARCAR ASISTENCIA')).toBe(true);
    expect(logoLongPress(renderer)).toBeUndefined();

    const screen = render(
      <DiagnosticsScreen onBack={jest.fn()} onOpenGallery={jest.fn()} />,
    );
    expect(textsOf(screen)).toEqual([]);
    expect(hasButton(screen, 'Galería de pantallas')).toBe(false);
    expect(mockGalleryLoads).not.toHaveBeenCalled();
  });

  it('in a development build: logo → diagnostics → «Galería de pantallas» → the gallery', async () => {
    const renderer = await appWith(true);
    const longPress = logoLongPress(renderer);
    expect(longPress).toBeDefined();
    act(() => longPress?.());
    await flush();
    expect(textsOf(renderer)).toContain('Diagnóstico');
    press(renderer, 'Galería de pantallas');
    await flush();
    expect(textsOf(renderer)).toContain('GALERIA');
    expect(mockGalleryLoads).toHaveBeenCalledTimes(1);
  });
});
