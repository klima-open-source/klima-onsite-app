/**
 * @jest-environment node
 */
import { HermesCheck, runHermesChecks } from '../../src/platform/hermes-checks';

describe('hermes checks', () => {
  it('every check passes on Node', () => {
    const results = runHermesChecks();

    expect(Object.keys(results).sort()).toEqual(
      Object.values(HermesCheck).sort(),
    );
    expect(results).toEqual({
      [HermesCheck.INTL_TIME_ZONE]: true,
      [HermesCheck.INTL_PARTS]: true,
      [HermesCheck.RANDOM_UUID]: true,
      [HermesCheck.UNICODE_REGEX]: true,
      [HermesCheck.ZOD_SCHEMAS]: true,
      [HermesCheck.ATOB]: true,
    });
  });

  it('a phone without atob fails only that check', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'atob');
    Object.defineProperty(globalThis, 'atob', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      const results = runHermesChecks();
      expect(results[HermesCheck.ATOB]).toBe(false);
      expect(results[HermesCheck.INTL_TIME_ZONE]).toBe(true);
    } finally {
      if (original) Object.defineProperty(globalThis, 'atob', original);
    }
  });
});
