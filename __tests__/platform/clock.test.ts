/**
 * The clock signals for the farm-entry record, over the app's own
 * `TimeIntegrity` module: read when it answers, unknown when it does not.
 */
import { NativeModules } from 'react-native';
import {
  CLOCK_SIGNALS_DEADLINE_MS,
  clockSignals,
} from '../../src/platform/clock';

afterEach(() => {
  delete (NativeModules as Record<string, unknown>).TimeIntegrity;
  jest.useRealTimers();
});

function install(module: Record<string, unknown>): void {
  (NativeModules as Record<string, unknown>).TimeIntegrity = module;
}

describe('the clock signals', () => {
  it('Android: one snapshot of both clocks, the boot counter and the automatic time', async () => {
    install({
      getClockAnchor: async () => ({ wallMs: 1000, elapsedMs: 50, bootCount: 7 }),
      getTimeSettings: async () => ({ autoTime: false, autoTimeZone: true }),
    });
    expect(await clockSignals()).toEqual({
      anchor: { wallMs: 1000, elapsedMs: 50 },
      bootCount: 7,
      autoTime: false,
    });
  });

  it('iOS: no boot counter (-1) and no automatic-time setting (null) are unknown', async () => {
    install({
      getClockAnchor: async () => ({ wallMs: 1000, elapsedMs: 50, bootCount: -1 }),
      getTimeSettings: async () => ({ autoTime: null, autoTimeZone: null }),
    });
    expect(await clockSignals()).toEqual({
      anchor: { wallMs: 1000, elapsedMs: 50 },
      bootCount: null,
      autoTime: null,
    });
  });

  it('no module, a failure or a malformed answer: unknown, never a throw', async () => {
    expect(await clockSignals()).toEqual({ anchor: null, bootCount: null, autoTime: null });
    install({
      getClockAnchor: async () => {
        throw new Error('x');
      },
      getTimeSettings: async () => 'auto',
    });
    expect(await clockSignals()).toEqual({ anchor: null, bootCount: null, autoTime: null });
  });

  it('a module that never answers is unknown after the deadline', async () => {
    jest.useFakeTimers();
    install({
      getClockAnchor: () => new Promise(() => undefined),
      getTimeSettings: () => new Promise(() => undefined),
    });
    const pending = clockSignals();
    await jest.advanceTimersByTimeAsync(CLOCK_SIGNALS_DEADLINE_MS);
    expect(await pending).toEqual({ anchor: null, bootCount: null, autoTime: null });
  });
});
