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
    });
  });
});
