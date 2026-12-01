import {
  assertTrustedLocation,
  MOCK_LOCATION_MESSAGE,
} from '../../src/facial/utils/locationIntegrity';

describe('location integrity', () => {
  it('rejects an OS-marked simulated location', () => {
    expect(() => assertTrustedLocation({ mocked: true }))
      .toThrow(MOCK_LOCATION_MESSAGE);
  });

  it('accepts a location marked as genuine', () => {
    expect(() => assertTrustedLocation({ mocked: false })).not.toThrow();
  });

  it('keeps compatibility when an older OS does not expose provenance', () => {
    expect(() => assertTrustedLocation({})).not.toThrow();
  });
});
