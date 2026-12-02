/**
 * @jest-environment node
 */
import { PresenceKind } from '~/features/presence/types';
import { factsOf } from '../../../src/onsite/presence/evidence';

const FARM = { id: 'a', code: '0054', site: { latitude: 9, longitude: -74 }, radiusM: 450 };
const T0 = Date.parse('2026-12-02T14:00:00.000Z');

describe('what goes with a fact', () => {
  it('the radius judged by, whether the exit was seen, and the signals the tracker kept with the reading that set the time', () => {
    const [fact] = factsOf(
      [
        {
          farmId: 'a',
          kind: PresenceKind.DEPARTURE,
          occurredAt: T0,
          exitObserved: true,
          signals: { mocked: false, elapsedMs: 880_000.4, bootCount: 7, autoTime: true },
        },
      ],
      [FARM],
    );
    expect(fact).toEqual({
      farmId: 'a',
      kind: PresenceKind.DEPARTURE,
      occurredAt: T0,
      exitObserved: true,
      radiusM: 450,
      mocked: false,
      elapsedMs: 880_000,
      bootCount: 7,
      autoTime: true,
    });
  });

  it('what cannot be known is null: a farm no longer in the catalog, a negative clock or counter', () => {
    const [fact] = factsOf(
      [
        {
          farmId: 'gone',
          kind: PresenceKind.ARRIVAL,
          occurredAt: T0,
          exitObserved: null,
          signals: { mocked: null, elapsedMs: -5, bootCount: -1, autoTime: null },
        },
      ],
      [FARM],
    );
    expect(fact).toMatchObject({
      radiusM: null,
      exitObserved: null,
      mocked: null,
      elapsedMs: null,
      bootCount: null,
      autoTime: null,
    });
  });

  it('a radius out of bounds is the one presenceOf judged by', () => {
    const [fact] = factsOf(
      [
        {
          farmId: 'a',
          kind: PresenceKind.ARRIVAL,
          occurredAt: T0,
          exitObserved: null,
          signals: { mocked: null, elapsedMs: null, bootCount: null, autoTime: null },
        },
      ],
      [{ ...FARM, radiusM: 5 }],
    );
    expect(fact.radiusM).toBe(300);
  });
});
