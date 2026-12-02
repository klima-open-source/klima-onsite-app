/**
 * The few browser types the shared Klima modules in `web/app/**` mention, so
 * they typecheck under the React Native config (`tsconfig.shared.json`).
 * Declarations only: Hermes provides none of these values. The native code
 * under `src/shell`, `src/onsite` and `src/platform` must not read them (ESLint
 * `no-restricted-globals`); it goes through the platform adapters instead.
 */
interface Navigator {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
}

interface Window {
  matchMedia(query: string): { matches: boolean };
}

declare const window: Window;

type NotificationPermission = 'default' | 'denied' | 'granted';

declare const navigator: Navigator;

/**
 * `newReport()` (`web/app/features/reports/today.ts:115`) calls
 * `crypto.randomUUID` on the phone. Hermes has no `crypto`: `polyfills.ts`
 * defines it over `react-native-get-random-values` before anything else runs.
 */
declare const crypto: { randomUUID(): string };

/**
 * Used by `web/app/features/reports/reminders.ts:236`. To be confirmed on a
 * device in Phase 1: if Hermes lacks it, the native code supplies a polyfill.
 */
declare function atob(data: string): string;

/**
 * `web/app/features/visits/extraction.ts` measures the bytes of an extraction
 * with it, on the server. The phone only takes that module's types (through
 * `visits/review.ts`), so nothing native calls it; the lint rule forbids it.
 */
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
