import { version } from '../../package.json';

/** From `package.json`, like the attendance module's own: the one version reachable from JS without a native module. */
export const NATIVE_APP_VERSION: string = version;

/** What the usage events carry as `app_version` (spec §3.3). */
export const USAGE_APP_VERSION = `native-${NATIVE_APP_VERSION}`;

/** `2`, `1.4` and `1.4.0` are all versions: the missing parts are zeros. */
const SEMVER = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/;

function parts(text: string): [number, number, number] | null {
  const match = SEMVER.exec(text.trim());
  return match
    ? [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)]
    : null;
}

/**
 * Whether the app is below the oldest build the server still welcomes. A
 * missing, empty or malformed minimum never marks it outdated: being outdated
 * only ever adds a band and a sheet, so doubt must not.
 */
export function isOutdated(
  current: string,
  minVersion: string | null,
): boolean {
  if (minVersion === null) return false;
  const minimum = parts(minVersion);
  const mine = parts(current);
  if (!minimum || !mine) return false;
  for (let i = 0; i < 3; i += 1) {
    if (mine[i] !== minimum[i]) return mine[i] < minimum[i];
  }
  return false;
}

/** The update sheet shows at most once per Bogotá day, and only for an outdated app. */
export function updateSheetDue(state: {
  outdated: boolean;
  lastShownDay: string | null;
  today: string;
}): boolean {
  return state.outdated && state.lastShownDay !== state.today;
}

const BOGOTA_UTC_OFFSET_MS = -5 * 60 * 60 * 1000;
/** The Bogotá calendar day (`YYYY-MM-DD`). Colombia has no daylight saving, so a fixed offset is exact and needs no `Intl`. */
export function bogotaDay(now: Date = new Date()): string {
  return new Date(now.getTime() + BOGOTA_UTC_OFFSET_MS)
    .toISOString()
    .slice(0, 10);
}
