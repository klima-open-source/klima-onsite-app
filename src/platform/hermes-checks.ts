import { APP_TIME_ZONE } from '~/config/app';
import { ReportSubmissionRequestSchema } from '~/features/reports/schemas';
import { newReport } from '~/features/reports/today';
import { dayAndMonth, hourIn, timeOfDay } from '~/utils/date';

/** What the shared Klima domain needs from the JS engine, checked on the phone itself. */
export enum HermesCheck {
  INTL_TIME_ZONE = 'intl_time_zone',
  INTL_PARTS = 'intl_parts',
  RANDOM_UUID = 'random_uuid',
  UNICODE_REGEX = 'unicode_regex',
  ZOD_SCHEMAS = 'zod_schemas',
  ATOB = 'atob',
}

const SAMPLE_INSTANT = new Date('2026-12-01T15:30:00Z');
const SAMPLE_PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const CHECKS: Record<HermesCheck, () => boolean> = {
  // The session reads the `sub` and `exp` of its JWT with it.
  [HermesCheck.ATOB]: () => typeof atob === 'function' && atob('YQ==') === 'a',
  [HermesCheck.INTL_TIME_ZONE]: () =>
    hourIn(APP_TIME_ZONE, SAMPLE_INSTANT) === 10,
  [HermesCheck.INTL_PARTS]: () =>
    timeOfDay(SAMPLE_INSTANT, APP_TIME_ZONE) === '10:30 a. m.' &&
    dayAndMonth(SAMPLE_INSTANT, APP_TIME_ZONE) === '1 de diciembre',
  [HermesCheck.RANDOM_UUID]: () => {
    const source = (globalThis as { crypto?: { randomUUID?: () => string } })
      .crypto;
    return (
      typeof source?.randomUUID === 'function' &&
      UUID_V4.test(source.randomUUID())
    );
  },
  [HermesCheck.UNICODE_REGEX]: () => /\p{L}/u.test('ñ'),
  [HermesCheck.ZOD_SCHEMAS]: () =>
    ReportSubmissionRequestSchema.safeParse(
      newReport(SAMPLE_PROJECT_ID, null, SAMPLE_INSTANT),
    ).success,
};

/** A check that throws is a check that failed: the point is to see which one the engine lacks. */
export function runHermesChecks(): Record<HermesCheck, boolean> {
  const results = {} as Record<HermesCheck, boolean>;
  for (const check of Object.values(HermesCheck)) {
    try {
      results[check] = CHECKS[check]();
    } catch {
      results[check] = false;
    }
  }
  return results;
}
