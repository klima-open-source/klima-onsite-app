import { AppState, Platform } from 'react-native';
import { filesReadable } from '../../src/platform/protected-data';

/** React Native's `AppState.currentState` is a plain value (the preset's mock makes it a function). */
function appStateIs(state: string | null): void {
  Object.defineProperty(AppState, 'currentState', {
    value: state,
    configurable: true,
    writable: true,
  });
}

describe('filesReadable', () => {
  const original = Object.getOwnPropertyDescriptor(AppState, 'currentState');

  afterEach(() => {
    jest.restoreAllMocks();
    if (original) Object.defineProperty(AppState, 'currentState', original);
  });

  it('on iOS, only with the app on screen: in the background the files may be locked', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    for (const [state, readable] of [
      ['active', true],
      ['inactive', true],
      ['background', false],
      ['unknown', false],
      [null, false],
    ] as const) {
      appStateIs(state);
      expect([state, filesReadable()]).toEqual([state, readable]);
    }
  });

  it('on Android, always: the app never starts before the first unlock', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    appStateIs('background');
    expect(filesReadable()).toBe(true);
  });
});
