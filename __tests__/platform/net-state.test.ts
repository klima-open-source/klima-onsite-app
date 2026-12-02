/**
 * @jest-environment node
 */
import type { NetInfoConfiguration } from '@react-native-community/netinfo';

interface NetInfoFake {
  __setConnected(value: boolean | null): void;
  __failFetch(value: boolean): void;
  __hangFetch(value: boolean): void;
  __configuration(): Partial<NetInfoConfiguration> | null;
  __listeners(): number;
  __reset(): void;
}

let netInfo: NetInfoFake;
let netState: typeof import('../../src/platform/net-state');

// A fresh module each time (it sets NetInfo up once), with the NetInfo it sees.
beforeEach(() => {
  jest.isolateModules(() => {
    netInfo = require('@react-native-community/netinfo');
    netState = require('../../src/platform/net-state');
  });
  netInfo.__reset();
});

const flush = () => new Promise(resolve => setImmediate(resolve));

describe('net-state', () => {
  it('says offline only when the phone says so; when it cannot tell, the app tries', async () => {
    expect(await netState.isConnected()).toBe(true);
    netInfo.__setConnected(false);
    expect(await netState.isConnected()).toBe(false);
    netInfo.__setConnected(null);
    expect(await netState.isConnected()).toBeNull();
    netInfo.__failFetch(true);
    expect(await netState.isConnected()).toBeNull();
  });

  it('a phone that never answers is "cannot tell" after its deadline: the run tries, it never waits forever', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      netInfo.__hangFetch(true);
      let answer: boolean | null | undefined;
      netState.isConnected().then(value => {
        answer = value;
      });
      await jest.advanceTimersByTimeAsync(netState.NET_STATE_DEADLINE_MS - 1);
      expect(answer).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);
      expect(answer).toBeNull();

      // An answer in time clears its deadline: no timer is left behind.
      netInfo.__hangFetch(false);
      expect(await netState.isConnected()).toBe(true);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells when the network comes back, and only then', async () => {
    const regained = jest.fn();
    const stop = netState.onConnectivityRegained(regained);
    await flush(); // the state at subscribing is not a change

    netInfo.__setConnected(true);
    netInfo.__setConnected(false);
    netInfo.__setConnected(false);
    expect(regained).not.toHaveBeenCalled();
    netInfo.__setConnected(true);
    expect(regained).toHaveBeenCalledTimes(1);
    netInfo.__setConnected(false);
    netInfo.__setConnected(null); // unknown counts as "try"
    expect(regained).toHaveBeenCalledTimes(2);

    stop();
    expect(netInfo.__listeners()).toBe(0);
    netInfo.__setConnected(false);
    netInfo.__setConnected(true);
    expect(regained).toHaveBeenCalledTimes(2);
  });

  it('never pings a server of its own to check the internet', async () => {
    expect(netInfo.__configuration()).toBeNull(); // nothing at import
    await netState.isConnected();

    const config = netInfo.__configuration();
    expect(config?.reachabilityShouldRun?.()).toBe(false);
  });
});
