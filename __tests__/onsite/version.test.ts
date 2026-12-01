/**
 * @jest-environment node
 */
import {
  NATIVE_APP_VERSION,
  USAGE_APP_VERSION,
  isOutdated,
  bogotaDay,
  updateSheetDue,
} from '../../src/onsite/version';
import { version as packageVersion } from '../../package.json';

describe('isOutdated', () => {
  it('1.4.0 is not below 1.4.0', () => {
    expect(isOutdated('1.4.0', '1.4.0')).toBe(false);
  });

  it('1.3.9 is below 1.4.0', () => {
    expect(isOutdated('1.3.9', '1.4.0')).toBe(true);
  });

  it('compares numbers, not text: 1.10.0 is above 1.9.0', () => {
    expect(isOutdated('1.10.0', '1.9.0')).toBe(false);
    expect(isOutdated('1.9.0', '1.10.0')).toBe(true);
  });

  it('a newer app is not outdated', () => {
    expect(isOutdated('2.0.0', '1.9.9')).toBe(false);
  });

  it.each([
    null,
    '',
    '  ',
    'abc',
    '1.4.0-beta',
    'v1.4.0',
    '1.x.0',
    '1.2.3.4',
    '.',
  ])('a missing or malformed minimum (%p) never marks outdated', minimum => {
    expect(isOutdated('1.0.0', minimum)).toBe(false);
  });

  it('a minimum with fewer parts is padded with zeros: 2 is 2.0.0 and 1.4 is 1.4.0', () => {
    expect(isOutdated('1.9.9', '2')).toBe(true);
    expect(isOutdated('2.0.0', '2')).toBe(false);
    expect(isOutdated('1.3.9', '1.4')).toBe(true);
    expect(isOutdated('1.4.0', '1.4')).toBe(false);
    expect(isOutdated('1.4.1', '1.4')).toBe(false);
  });

  it('an app version with fewer parts is padded too', () => {
    expect(isOutdated('1.4', '1.4.1')).toBe(true);
    expect(isOutdated('2', '1.9.9')).toBe(false);
  });

  it('a malformed app version never marks outdated', () => {
    expect(isOutdated('dev', '1.4.0')).toBe(false);
  });
});

describe('versions of the app', () => {
  it('come from package.json', () => {
    expect(NATIVE_APP_VERSION).toBe(packageVersion);
    expect(USAGE_APP_VERSION).toBe(`native-${packageVersion}`);
  });
});

describe('updateSheetDue', () => {
  it('shows at most once a day, only when outdated', () => {
    const today = '2026-12-01';
    expect(updateSheetDue({ outdated: true, lastShownDay: null, today })).toBe(
      true,
    );
    expect(
      updateSheetDue({ outdated: true, lastShownDay: '2026-11-30', today }),
    ).toBe(true);
    expect(updateSheetDue({ outdated: true, lastShownDay: today, today })).toBe(
      false,
    );
    expect(updateSheetDue({ outdated: false, lastShownDay: null, today })).toBe(
      false,
    );
  });
});

describe('bogotaDay', () => {
  it('is the Colombian calendar day, not the UTC one', () => {
    // 21:00 in Bogotá on Dec 1 is already Dec 2 in UTC.
    expect(bogotaDay(new Date('2026-12-02T02:00:00Z'))).toBe('2026-12-01');
    expect(bogotaDay(new Date('2026-12-02T05:00:00Z'))).toBe('2026-12-02');
    expect(bogotaDay(new Date('2026-12-01T04:59:59Z'))).toBe('2026-11-30');
  });
});
