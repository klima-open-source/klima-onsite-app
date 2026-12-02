/**
 * @jest-environment node
 */
import { PresenceKind } from '~/features/presence/types';
import { factsOf } from '../../../src/onsite/presence/evidence';

const FARM = { id: 'a', code: '0054', site: { latitude: 9, longitude: -74 }, radiusM: 450 };
const T0 = Date.parse('2026-12-02T14:00:00.000Z');

describe('what goes with a fact', () => {
  it('the radius judged by, the reading’s signals, and the monotonic clock at the fact’s own time', () => {
    const [fact] = factsOf(
      [{ farmId: 'a', kind: PresenceKind.ARRIVAL, occurredAt: T0 }],
      [FARM],
      {
        mocked: false,
        anchor: { wallMs: T0 + 120_000, elapsedMs: 1_000_000 },
        bootCount: 7,
        autoTime: true,
      },
    );
    expect(fact).toEqual({
      farmId: 'a',
      kind: PresenceKind.ARRIVAL,
      occurredAt: T0,
      radiusM: 450,
      mocked: false,
      elapsedMs: 880_000,
      bootCount: 7,
      autoTime: true,
    });
  });

  it('what cannot be known is null: a fact from before the last boot, a farm no longer in the catalog, a negative counter', () => {
    const [fact] = factsOf(
      [{ farmId: 'gone', kind: PresenceKind.DEPARTURE, occurredAt: T0 }],
      [FARM],
      {
        mocked: null,
        anchor: { wallMs: T0 + 10_000_000, elapsedMs: 5_000 },
        bootCount: -1,
        autoTime: null,
      },
    );
    expect(fact).toMatchObject({
      radiusM: null,
      mocked: null,
      elapsedMs: null,
      bootCount: null,
      autoTime: null,
    });
  });

  it('a radius out of bounds is the one presenceOf judged by', () => {
    const [fact] = factsOf(
      [{ farmId: 'a', kind: PresenceKind.ARRIVAL, occurredAt: T0 }],
      [{ ...FARM, radiusM: 5 }],
      { mocked: null, anchor: null, bootCount: null, autoTime: null },
    );
    expect(fact.radiusM).toBe(300);
  });
});
