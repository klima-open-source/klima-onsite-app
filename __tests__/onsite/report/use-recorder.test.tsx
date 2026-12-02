/**
 * @jest-environment node
 */
import fs from 'fs';
import React from 'react';
import { AppState, Text } from 'react-native';
import { act } from 'react-test-renderer';
import type { Recorder } from '../../../src/onsite/report/recorder';
import { useRecorder } from '../../../src/onsite/report/useRecorder';
import { render } from '../../../test-support/screen';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

interface SoundFake {
  __isRecording(): boolean;
  __reset(): void;
}
interface KeepAwakeFake {
  __isOn(): boolean;
  __reset(): void;
}
const sound: SoundFake = require('react-native-nitro-sound');
const keepAwake: KeepAwakeFake = require('@sayem314/react-native-keep-awake');

let phone: Phone;
let seen: Recorder | null = null;

function Screen(props: {
  onAbandoned: Parameters<typeof useRecorder>[0];
}): React.JSX.Element {
  seen = useRecorder(props.onAbandoned, {
    files: phone.files,
    newId: () => 'm1',
  });
  return <Text>AUDIO</Text>;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) {
      await new Promise(resolve => setImmediate(resolve));
    }
  });
}

const original = Object.getOwnPropertyDescriptor(AppState, 'currentState');

beforeEach(() => {
  phone = newPhone();
  seen = null;
  sound.__reset();
  keepAwake.__reset();
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
    writable: true,
  });
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});

afterEach(() => {
  jest.useRealTimers();
  if (original) Object.defineProperty(AppState, 'currentState', original);
});

describe('useRecorder', () => {
  it('a screen that goes away while recording stops it, lets the microphone go, and keeps what was said', async () => {
    const onAbandoned = jest.fn();
    const tree = render(<Screen onAbandoned={onAbandoned} />);
    await act(async () => {
      await seen?.start();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4_000);
    });

    act(() => tree.unmount());
    await settle();

    expect(sound.__isRecording()).toBe(false);
    expect(keepAwake.__isOn()).toBe(false);
    expect(onAbandoned).toHaveBeenCalledTimes(1);
    const [audio] = onAbandoned.mock.calls[0];
    expect(audio).toMatchObject({ mediaId: 'm1', durationS: 4 });
    expect(fs.existsSync(audio.tmpPath)).toBe(true);
  });

  it('a screen that goes away with nothing under way hands nothing over', async () => {
    const onAbandoned = jest.fn();
    const tree = render(<Screen onAbandoned={onAbandoned} />);
    await act(async () => {
      await seen?.start();
      await jest.advanceTimersByTimeAsync(2_000);
      await seen?.stop();
    });

    act(() => tree.unmount());
    await settle();

    expect(onAbandoned).not.toHaveBeenCalled();
  });
});
