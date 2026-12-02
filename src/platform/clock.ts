/**
 * The phone's clock signals for the farm-entry record: one snapshot of the
 * wall clock and the monotonic clock, the boot counter, and whether the time
 * is automatic. Over the app's own `TimeIntegrity` native module (Android and
 * iOS, registered in `MainApplication.kt` / `TimeIntegrity.m`), read directly
 * here: attendance's wrapper (`src/facial/utils/timeIntegrity.ts`) stays as it
 * is. Never throws and never waits long: a signal that cannot be read is null,
 * never a reason to lose a fact.
 */
import { NativeModules } from 'react-native';

export interface ClockSignals {
  /** The wall clock and the monotonic clock (ms since boot), read at one instant. */
  anchor: { wallMs: number; elapsedMs: number } | null;
  /** How many times the phone booted (Android); null when unknown (iOS has none). */
  bootCount: number | null;
  /** The phone keeps its time automatically (Android); null when unknown (iOS does not say). */
  autoTime: boolean | null;
}

const UNKNOWN: ClockSignals = { anchor: null, bootCount: null, autoTime: null };

/** Past this the signals are unknown: they are read next to a reading, which must not wait for them. */
export const CLOCK_SIGNALS_DEADLINE_MS = 1_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function method(name: string): (() => Promise<unknown>) | null {
  const module: unknown = NativeModules.TimeIntegrity;
  if (!isRecord(module)) return null;
  const candidate = module[name];
  return typeof candidate === 'function'
    ? () => Promise.resolve(candidate.call(module))
    : null;
}

async function read(): Promise<ClockSignals> {
  const getAnchor = method('getClockAnchor');
  const getSettings = method('getTimeSettings');
  const [anchor, settings] = await Promise.all([
    getAnchor ? getAnchor().catch(() => null) : null,
    getSettings ? getSettings().catch(() => null) : null,
  ]);
  const wallMs = isRecord(anchor) ? anchor.wallMs : undefined;
  const elapsedMs = isRecord(anchor) ? anchor.elapsedMs : undefined;
  const bootCount = isRecord(anchor) ? anchor.bootCount : undefined;
  const autoTime = isRecord(settings) ? settings.autoTime : undefined;
  return {
    anchor:
      typeof wallMs === 'number' && typeof elapsedMs === 'number'
        ? { wallMs, elapsedMs }
        : null,
    // iOS answers -1: no counter.
    bootCount:
      typeof bootCount === 'number' && bootCount >= 0 ? bootCount : null,
    autoTime: typeof autoTime === 'boolean' ? autoTime : null,
  };
}

export async function clockSignals(): Promise<ClockSignals> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ClockSignals>(resolve => {
    deadline = setTimeout(() => resolve(UNKNOWN), CLOCK_SIGNALS_DEADLINE_MS);
  });
  try {
    return await Promise.race([read().catch(() => UNKNOWN), late]);
  } finally {
    clearTimeout(deadline);
  }
}
