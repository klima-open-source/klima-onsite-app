import { NativeModules } from 'react-native';

/**
 * Time-integrity signals for tamper-resistant attendance.
 *
 * The phone wall clock is user-settable, so offline a user can wind it to fake a
 * check-in time. This wraps the native module (Android + iOS) exposing signals that
 * survive wall-clock tampering WITHOUT a satellite lock or network:
 *   - getClockAnchor → (wall, monotonic, bootCount): the backend compares
 *     wall-vs-monotonic across check-ins and reconstructs true time from one online
 *     anchor; also gives an unspoofable freshness age for the cached GPS fix.
 *   - getTimeSettings → "automatic date & time" on/off (Android only; iOS has no
 *     API → null): manual changes require it off, so off is a tamper flag.
 *
 * Both platforms provide the monotonic clock (Android elapsedRealtime / iOS
 * mach_continuous_time). iOS has no boot counter (bootCount = -1; reboot inferred
 * from elapsedMs resetting) and no auto-time setting (getTimeSettings → null).
 * Every helper degrades to null/"unknown" without a platform guard at the call site.
 */
const native = NativeModules.TimeIntegrity as
  | {
      getTimeSettings: () => Promise<{ autoTime: boolean | null; autoTimeZone: boolean | null }>;
      getClockAnchor: () => Promise<{ wallMs: number; elapsedMs: number; bootCount: number }>;
    }
  | undefined;

export interface TimeSettings {
  // True when the OS keeps the clock automatically. False is a tamper flag:
  // setting the clock by hand requires turning this off. null = unknown (iOS).
  autoTime: boolean | null;
  autoTimeZone: boolean | null;
}

export interface ClockAnchor {
  // Wall clock (epoch ms) — spoofable; what the user sees / sets.
  wallMs: number;
  // Monotonic clock (ms since boot, counts deep sleep) — NOT user-settable. null
  // only when the native module is absent.
  elapsedMs: number | null;
  // Increments on every reboot (Android); -1 on iOS / unknown (reboot inferred from
  // an elapsedMs reset). null when the module is absent.
  bootCount: number | null;
}

/** Auto date/time settings. All-null on iOS / when the module is absent. */
export async function getTimeSettings(): Promise<TimeSettings> {
  if (!native) {
    return { autoTime: null, autoTimeZone: null };
  }
  try {
    const s = await native.getTimeSettings();
    return { autoTime: s.autoTime ?? null, autoTimeZone: s.autoTimeZone ?? null };
  } catch {
    return { autoTime: null, autoTimeZone: null };
  }
}

/**
 * Snapshot of the wall clock, the monotonic clock, and the boot counter. When the
 * module is absent, elapsedMs and bootCount are null and wallMs falls back to
 * Date.now() so callers still get a usable wall time.
 */
export async function getClockAnchor(): Promise<ClockAnchor> {
  if (!native) {
    return { wallMs: Date.now(), elapsedMs: null, bootCount: null };
  }
  try {
    const a = await native.getClockAnchor();
    return { wallMs: a.wallMs, elapsedMs: a.elapsedMs, bootCount: a.bootCount };
  } catch {
    return { wallMs: Date.now(), elapsedMs: null, bootCount: null };
  }
}
