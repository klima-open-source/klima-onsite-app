import { OnsiteStorageKey } from '../auth/profile-cache';
import type { KeyValueStore } from '../auth/profile-cache';

const MS_PER_SECOND = 1_000;

/**
 * The wait the server asked for before the phone's own account is requested
 * again (a 429's `Retry-After`), kept so that leaving the screen and coming
 * back does not ask sooner. It holds a moment, nothing about anyone.
 */
export interface DeviceBackoff {
  /** Whole seconds still to wait; 0 when none (or when it cannot be read: asking is then the person's call). */
  remainingSeconds(): Promise<number>;
  hold(seconds: number): Promise<void>;
}

export function createDeviceBackoff(
  storage: KeyValueStore,
  now: () => number = Date.now,
): DeviceBackoff {
  return {
    async remainingSeconds() {
      try {
        const raw = await storage.getItem(OnsiteStorageKey.DEVICE_RETRY_AT);
        const until = raw === null ? Number.NaN : Number(raw);
        return Number.isFinite(until)
          ? Math.max(0, Math.ceil((until - now()) / MS_PER_SECOND))
          : 0;
      } catch {
        return 0;
      }
    },
    async hold(seconds) {
      try {
        await storage.setItem(
          OnsiteStorageKey.DEVICE_RETRY_AT,
          String(now() + seconds * MS_PER_SECOND),
        );
      } catch {
        // The wait is also held in memory by the screen for this visit; a store that fails costs only that.
      }
    },
  };
}
