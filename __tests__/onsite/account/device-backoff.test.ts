/**
 * @jest-environment node
 */
import { createDeviceBackoff } from '../../../src/onsite/account/device-backoff';
import type { KeyValueStore } from '../../../src/onsite/auth/profile-cache';

function memory(): KeyValueStore & { items: Record<string, string> } {
  const items: Record<string, string> = {};
  return {
    items,
    getItem: async key => items[key] ?? null,
    setItem: async (key, value) => {
      items[key] = value;
    },
    removeItem: async key => {
      delete items[key];
    },
  };
}

describe('the wait before the phone’s account is asked for again', () => {
  it('holds what the server asked, counting down, and survives a new instance (a new visit)', async () => {
    const storage = memory();
    let now = 1_000_000;
    const first = createDeviceBackoff(storage, () => now);
    expect(await first.remainingSeconds()).toBe(0);
    await first.hold(90);
    expect(await first.remainingSeconds()).toBe(90);
    now += 30_500;
    expect(
      await createDeviceBackoff(storage, () => now).remainingSeconds(),
    ).toBe(60);
    now += 60_000;
    expect(await first.remainingSeconds()).toBe(0);
  });

  it('a store that fails or holds rubbish never blocks anyone', async () => {
    const broken: KeyValueStore = {
      getItem: async () => {
        throw new Error('no');
      },
      setItem: async () => {
        throw new Error('no');
      },
      removeItem: async () => undefined,
    };
    const backoff = createDeviceBackoff(broken);
    await expect(backoff.hold(60)).resolves.toBeUndefined();
    expect(await backoff.remainingSeconds()).toBe(0);
    const storage = memory();
    storage.items['klima-onsite:device-retry-at'] = 'mañana';
    expect(await createDeviceBackoff(storage).remainingSeconds()).toBe(0);
  });
});
