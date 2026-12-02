/**
 * @jest-environment node
 */
import { PresenceKind } from '~/features/presence/types';
import type { PresenceFarm } from '~/features/visits/presence';
import { OM_FAR_MARGIN_M } from '~/features/visits/rules';
import {
  ARRIVAL_DWELL_MS,
  ARRIVAL_MAX_ACCURACY_M,
  EMPTY_TRACKER,
  FLAP_WINDOW_MS,
  TRACKER_FUTURE_STATE_MS,
  trackFix,
} from '../../../src/onsite/presence/tracker';
import type {
  Fix,
  PresenceEvent,
  TrackerState,
} from '../../../src/onsite/presence/tracker';

// The tracker is fed readings one at a time, each built at an exact distance
// from a farm's point, so the borders of presenceOf (radius plus accuracy, the
// doubtful band of 250 m more, the 500 m accuracy cap) are tested where they are.

const EARTH_RADIUS_M = 6_371_000;
const MINUTE = 60_000;
const T0 = Date.parse('2026-12-02T14:00:00.000Z');

/** `metres` due north of a point, along the meridian (its haversine is exactly that). */
function north(
  from: { latitude: number; longitude: number },
  metres: number,
): { latitude: number; longitude: number } {
  return {
    latitude: from.latitude + ((metres / EARTH_RADIUS_M) * 180) / Math.PI,
    longitude: from.longitude,
  };
}

const HERE = { latitude: 9.5, longitude: -74.5 };

function farm(
  id: string,
  site: { latitude: number; longitude: number } | null,
  radiusM = 300,
  code = id.toUpperCase(),
): PresenceFarm {
  return { id, code, site, radiusM };
}

const A = farm('a', HERE);

function fix(
  point: { latitude: number; longitude: number },
  at: number,
  accuracyM: number | null = 10,
): Fix {
  return { ...point, accuracyM, at };
}

/** Which farm, which way, when: what these tests look at (the evidence has its own tests). */
type Brief = Pick<PresenceEvent, 'farmId' | 'kind' | 'occurredAt'>;

/** Feeds the readings in order; returns every event (briefly) and the state at the end. */
function run(
  fixes: readonly Fix[],
  farms: readonly PresenceFarm[] = [A],
  from: TrackerState = EMPTY_TRACKER,
): { events: Brief[]; state: TrackerState; full: PresenceEvent[] } {
  let state = from;
  const full: PresenceEvent[] = [];
  for (const reading of fixes) {
    const step = trackFix(state, reading, farms);
    state = step.state;
    full.push(...step.events);
  }
  const events = full.map(({ farmId, kind, occurredAt }) => ({ farmId, kind, occurredAt }));
  return { events, state, full };
}

const entered = (farmId: string, occurredAt: number): Brief => ({
  farmId,
  kind: PresenceKind.ARRIVAL,
  occurredAt,
});
const left = (farmId: string, occurredAt: number): Brief => ({
  farmId,
  kind: PresenceKind.DEPARTURE,
  occurredAt,
});

/** The last sighting of `insideA()`: where every unobserved departure of it is dated. */
const LAST_SEEN_A = T0 + ARRIVAL_DWELL_MS;

/** A state with farm A entered at T0 (its arrival confirmed two minutes later). */
function insideA(): TrackerState {
  return run([fix(HERE, T0), fix(HERE, T0 + ARRIVAL_DWELL_MS)]).state;
}

describe('the presence tracker: arriving', () => {
  it('a reading on the farm is an arrival, and only time inside makes it an entry, dated when it began', () => {
    const table: Array<[string, Fix[], Brief[]]> = [
      ['one reading', [fix(HERE, T0)], []],
      [
        'one minute later, still on it',
        [fix(HERE, T0), fix(HERE, T0 + MINUTE)],
        [],
      ],
      [
        'a hair short of the dwell',
        [fix(HERE, T0), fix(HERE, T0 + ARRIVAL_DWELL_MS - 1)],
        [],
      ],
      [
        'exactly the dwell',
        [fix(HERE, T0), fix(HERE, T0 + ARRIVAL_DWELL_MS)],
        [entered('a', T0)],
      ],
      [
        'long after, never told twice',
        [
          fix(HERE, T0),
          fix(HERE, T0 + ARRIVAL_DWELL_MS),
          fix(HERE, T0 + 10 * MINUTE),
        ],
        [entered('a', T0)],
      ],
    ];
    for (const [name, fixes, expected] of table) {
      expect([name, run(fixes).events]).toEqual([name, expected]);
    }
  });

  it('passing by is not an entry: a reading far away cancels the arrival', () => {
    const far = north(HERE, 2000);
    expect(
      run([fix(HERE, T0), fix(far, T0 + MINUTE), fix(HERE, T0 + 3 * MINUTE)])
        .events,
    ).toEqual([]);
    // Coming back starts a new arrival, dated anew.
    expect(
      run([
        fix(HERE, T0),
        fix(far, T0 + MINUTE),
        fix(HERE, T0 + 3 * MINUTE),
        fix(HERE, T0 + 5 * MINUTE),
      ]).events,
    ).toEqual([entered('a', T0 + 3 * MINUTE)]);
  });

  it('the doubtful band neither confirms nor cancels an arrival', () => {
    // r = 300, a = 10: on the farm up to 310 m, doubtful up to 560 m.
    const band = north(HERE, 400);
    expect(run([fix(HERE, T0), fix(band, T0 + 5 * MINUTE)]).events).toEqual(
      [],
    );
    expect(
      run([
        fix(HERE, T0),
        fix(band, T0 + 5 * MINUTE),
        fix(HERE, T0 + 6 * MINUTE),
      ]).events,
    ).toEqual([entered('a', T0)]);
    // A first reading in the band is not an arrival at all.
    expect(
      run([fix(band, T0), fix(band, T0 + 5 * MINUTE)]).events,
    ).toEqual([]);
  });

  it('a sighting is inside the radius itself: radius plus accuracy is not enough', () => {
    const inside = north(HERE, 299.9);
    expect(
      run([fix(inside, T0, 30), fix(inside, T0 + ARRIVAL_DWELL_MS, 30)]).events,
    ).toEqual([entered('a', T0)]);
    const edge = north(HERE, 300.1);
    expect(
      run([fix(edge, T0, 30), fix(edge, T0 + ARRIVAL_DWELL_MS, 30)]).events,
    ).toEqual([]);
  });
});

describe('the presence tracker: readings that say nothing', () => {
  it('never enters from a reading vaguer than the cap, nor from one without an accuracy', () => {
    for (const accuracy of [
      500.001,
      5000,
      null,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect([
        accuracy,
        run([fix(HERE, T0, accuracy), fix(HERE, T0 + 10 * MINUTE, accuracy)])
          .events,
      ]).toEqual([accuracy, []]);
    }
    // The 500 m cap still lets a reading say «far»; an arrival needs a sharper one (below).
    expect(
      run([fix(HERE, T0, 500), fix(HERE, T0 + ARRIVAL_DWELL_MS, 500)]).events,
    ).toEqual([]);
  });

  it('a vague reading neither confirms an arrival nor ends a stay', () => {
    const vague = (point: { latitude: number; longitude: number }, at: number) =>
      fix(point, at, 900);
    expect(
      run([fix(HERE, T0), vague(HERE, T0 + 5 * MINUTE)]).events,
    ).toEqual([]);
    expect(
      run([vague(north(HERE, 9000), T0 + 10 * MINUTE)], [A], insideA()).events,
    ).toEqual([]);
  });

  it('positions that cannot exist say nothing', () => {
    for (const point of [
      { latitude: 0, longitude: 0 },
      { latitude: 91, longitude: -74.5 },
      { latitude: Number.NaN, longitude: -74.5 },
    ]) {
      expect(
        run([fix(point, T0 + 10 * MINUTE)], [A], insideA()).events,
      ).toEqual([]);
    }
  });

  it('a farm without a usable point is never entered', () => {
    for (const site of [null, { latitude: 0, longitude: 0 }]) {
      const pointless = farm('p', site);
      expect(
        run([fix(HERE, T0), fix(HERE, T0 + 10 * MINUTE)], [pointless]).events,
      ).toEqual([]);
    }
  });

  it('a reading whose time is not a number changes nothing', () => {
    const before = insideA();
    const step = trackFix(
      before,
      fix(north(HERE, 9000), Number.NaN),
      [A],
    );
    expect(step).toEqual({ state: before, events: [] });
  });
});

describe('the presence tracker: leaving, with hysteresis', () => {
  it('only a reading past the doubtful band is a departure, dated at the last sighting', () => {
    // r = 300, a = 10: past 560 m is far.
    const table: Array<[number, Brief[]]> = [
      [310, []],
      [400, []],
      [300 + 10 + OM_FAR_MARGIN_M, []],
      [300 + 10 + OM_FAR_MARGIN_M + 0.01, [left('a', LAST_SEEN_A)]],
      [5000, [left('a', LAST_SEEN_A)]],
    ];
    for (const [metres, expected] of table) {
      expect([
        metres,
        run([fix(north(HERE, metres), T0 + 10 * MINUTE)], [A], insideA())
          .events,
      ]).toEqual([metres, expected]);
    }
  });

  it('jitter across the border of the farm is not an entry and a departure', () => {
    // A phone left on a table at the edge: readings wander in and out of the radius.
    const readings = [305, 320, 290, 450, 310, 520, 300, 400].map(
      (metres, i) => fix(north(HERE, metres), T0 + 10 * MINUTE + i * MINUTE),
    );
    expect(run(readings, [A], insideA()).events).toEqual([]);
  });

  it('a vaguer reading reaches farther before it calls the phone far', () => {
    // 700 m away: far with an accuracy of 10 m (past 560), doubtful with 150 m (up to 700).
    const spot = north(HERE, 700);
    expect(
      run([fix(spot, T0 + 10 * MINUTE, 150)], [A], insideA()).events,
    ).toEqual([]);
    expect(
      run([fix(spot, T0 + 10 * MINUTE, 10)], [A], insideA()).events,
    ).toEqual([left('a', LAST_SEEN_A)]);
  });
});

describe('the presence tracker: flapping', () => {
  const far = north(HERE, 2000);

  it('no departure within the window of an entry: the far reading is taken for noise', () => {
    // Entered at T0 (confirmed at T0 + 2 min); far at T0 + 4 min is inside the window.
    expect(FLAP_WINDOW_MS).toBeGreaterThan(4 * MINUTE);
    const early = run([fix(far, T0 + 4 * MINUTE)], [A], insideA());
    expect(early.events).toEqual([]);
    // The next far reading past the window is the departure, dated at the last sighting.
    const later = run(
      [fix(far, T0 + FLAP_WINDOW_MS)],
      [A],
      early.state,
    );
    expect(later.events).toEqual([left('a', LAST_SEEN_A)]);
  });

  it('no new arrival within the window of a departure', () => {
    // Left at the last sighting (T0 + 2 min), seen far at T0 + 5 min.
    const out = run([fix(far, T0 + FLAP_WINDOW_MS)], [A], insideA());
    expect(out.events).toEqual([left('a', LAST_SEEN_A)]);
    const until = LAST_SEEN_A + FLAP_WINDOW_MS;
    // Readings on the farm inside the window are ignored.
    expect(
      run([fix(HERE, until - MINUTE), fix(HERE, until - 1)], [A], out.state)
        .events,
    ).toEqual([]);
    // Past the window, an arrival starts and needs its own dwell.
    expect(
      run(
        [fix(HERE, until), fix(HERE, until + ARRIVAL_DWELL_MS)],
        [A],
        out.state,
      ).events,
    ).toEqual([entered('a', until)]);
  });

  it('whatever the readings, two opposite events of one farm are never closer than the window', () => {
    // A long walk in and out of the farm, every 30 s, with a noisy GPS.
    const pattern = [0, 0, 2000, 0, 0, 0, 0, 0, 2000, 2000, 0, 2000, 0, 0, 0, 0];
    const fixes = Array.from({ length: 160 }, (_, i) =>
      fix(north(HERE, pattern[i % pattern.length]), T0 + i * 30_000),
    );
    const { events } = run(fixes);
    expect(events.length).toBeGreaterThan(2);
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].kind).not.toBe(events[i - 1].kind);
      const gap = events[i].occurredAt - events[i - 1].occurredAt;
      expect(gap).toBeGreaterThanOrEqual(
        Math.min(FLAP_WINDOW_MS, ARRIVAL_DWELL_MS),
      );
      if (events[i].kind === PresenceKind.ARRIVAL) {
        expect(gap).toBeGreaterThanOrEqual(FLAP_WINDOW_MS);
      }
      // And never a departure later than the last sighting before it.
      if (events[i].kind === PresenceKind.DEPARTURE) {
        const seen = fixes
          .filter(reading => reading.at <= events[i].occurredAt && pattern[(reading.at - T0) / 30_000 % pattern.length] === 0)
          .map(reading => reading.at);
        expect(seen).toContain(events[i].occurredAt);
      }
    }
  });
});

describe('the presence tracker: two farms', () => {
  it('overlapping circles: inside both is an entry to each, leaving one keeps the other', () => {
    // 200 m apart, 300 m radius each: between them is inside both.
    const B = farm('b', north(HERE, 200));
    const between = north(HERE, 100);
    const both = run(
      [fix(between, T0), fix(between, T0 + ARRIVAL_DWELL_MS)],
      [A, B],
    );
    expect(both.events).toEqual([entered('a', T0), entered('b', T0)]);
    // 600 m north of A is 400 m from B: far from A (past 560 m), in B's band: A ends, B stays.
    const step = run(
      [fix(north(HERE, 600), T0 + 10 * MINUTE)],
      [A, B],
      both.state,
    );
    expect(step.events).toEqual([left('a', LAST_SEEN_A)]);
  });

  it('two farms side by side: walking from one to the other leaves the first and enters the second', () => {
    const B = farm('b', north(HERE, 700));
    const walk = [
      fix(HERE, T0),
      fix(HERE, T0 + ARRIVAL_DWELL_MS),
      fix(north(HERE, 700), T0 + 12 * MINUTE),
      fix(north(HERE, 700), T0 + 14 * MINUTE),
    ];
    expect(run(walk, [A, B]).events).toEqual([
      entered('a', T0),
      left('a', LAST_SEEN_A),
      entered('b', T0 + 12 * MINUTE),
    ]);
  });

  it('events of one reading come in a fixed order, whatever the order of the catalog', () => {
    const B = farm('b', north(HERE, 200));
    const between = north(HERE, 100);
    const fixes = [fix(between, T0), fix(between, T0 + ARRIVAL_DWELL_MS)];
    expect(run(fixes, [B, A]).events).toEqual(run(fixes, [A, B]).events);
  });

  it('a farm that leaves the catalog closes its stay at the last sighting, and is forgotten', () => {
    const B = farm('b', north(HERE, 5000));
    const inside = insideA();
    const step = run([fix(north(HERE, 9000), T0 + 10 * MINUTE)], [B], inside);
    expect(step.events).toEqual([left('a', LAST_SEEN_A)]);
    expect(step.state.farms).toEqual({});
  });
});

describe('the presence tracker: time', () => {
  it('a reading dated at or before the last one is stale (late, or the clock went back): it changes nothing', () => {
    const start = run([fix(HERE, T0 + 10 * MINUTE)]);
    // The clock went back 10 minutes: these would otherwise confirm, and then end, the stay.
    const stale = run(
      [
        // The same time again: a reading delivered twice.
        fix(north(HERE, 9000), T0 + 10 * MINUTE),
        fix(HERE, T0 + 9 * MINUTE),
        fix(north(HERE, 9000), T0 + 5 * MINUTE),
      ],
      [A],
      start.state,
    );
    expect(stale.events).toEqual([]);
    expect(stale.state).toEqual(start.state);
    // Once the clock is past the last reading again, it goes on.
    expect(
      run(
        [fix(HERE, T0 + 10 * MINUTE + ARRIVAL_DWELL_MS)],
        [A],
        stale.state,
      ).events,
    ).toEqual([entered('a', T0 + 10 * MINUTE)]);
  });

  it('a stale reading cannot end a stay either', () => {
    const inside = insideA();
    expect(
      run([fix(north(HERE, 9000), T0 + MINUTE)], [A], inside).events,
    ).toEqual([]);
  });
});

describe('the presence tracker: what it keeps and gives', () => {
  it('neither the events nor the state carry a position', () => {
    const B = farm('b', north(HERE, 700));
    const { events, state } = run(
      [
        fix(HERE, T0),
        fix(HERE, T0 + ARRIVAL_DWELL_MS),
        fix(north(HERE, 700), T0 + 12 * MINUTE),
      ],
      [A, B],
    );
    for (const event of run([fix(HERE, T0), fix(HERE, T0 + ARRIVAL_DWELL_MS)]).full) {
      expect(Object.keys(event).sort()).toEqual([
        'exitObserved',
        'farmId',
        'kind',
        'occurredAt',
        'signals',
      ]);
    }
    expect(events.length).toBeGreaterThan(0);
    const kept = JSON.stringify(state);
    expect(kept).not.toMatch(/latitude|longitude|accuracy/);
    expect(kept).not.toContain('9.5');
    expect(kept).not.toContain('74.5');
  });

  it('never changes the state it is given', () => {
    const before = insideA();
    const copy = JSON.parse(JSON.stringify(before));
    trackFix(before, fix(north(HERE, 9000), T0 + 10 * MINUTE), [A]);
    expect(before).toEqual(copy);
  });

  it('forgets a departure once its window is over', () => {
    const out = run([fix(north(HERE, 9000), T0 + 10 * MINUTE)], [A], insideA());
    expect(Object.keys(out.state.farms)).toEqual(['a']);
    const later = run(
      [fix(north(HERE, 9000), T0 + 10 * MINUTE + FLAP_WINDOW_MS)],
      [A],
      out.state,
    );
    expect(later.state.farms).toEqual({});
  });
});

describe('the presence tracker: an arrival needs a sharp reading (I5)', () => {
  it('a neighbour 700 m away with two 450 m network readings is no entry', () => {
    const neighbour = north(HERE, 700);
    expect(
      run([fix(neighbour, T0, 450), fix(neighbour, T0 + 15 * MINUTE, 450)]).events,
    ).toEqual([]);
  });

  it('the threshold: at it a reading starts and confirms, past it neither', () => {
    expect(ARRIVAL_MAX_ACCURACY_M).toBe(120);
    expect(
      run([fix(HERE, T0, 120), fix(HERE, T0 + ARRIVAL_DWELL_MS, 120)]).events,
    ).toEqual([entered('a', T0)]);
    expect(
      run([fix(HERE, T0, 120.01), fix(HERE, T0 + ARRIVAL_DWELL_MS, 120.01)]).events,
    ).toEqual([]);
    // A vague reading does not confirm an arrival a sharp one started.
    expect(
      run([fix(HERE, T0, 10), fix(HERE, T0 + ARRIVAL_DWELL_MS, 300)]).events,
    ).toEqual([]);
  });

  it('a departure still takes any reading up to the 500 m cap', () => {
    expect(
      run([fix(north(HERE, 2000), T0 + 10 * MINUTE, 450)], [A], insideA()).events,
    ).toEqual([left('a', LAST_SEEN_A)]);
  });
});

describe('the presence tracker: a state from the future (M5)', () => {
  it('a state dated far ahead of the reading (a clock set back after running ahead) starts over', () => {
    const ahead = run([fix(HERE, T0 + 5 * 60 * MINUTE)]);
    const back = run([fix(HERE, T0 + 5 * 60 * MINUTE - TRACKER_FUTURE_STATE_MS - 1)], [A], ahead.state);
    expect(back.state.lastFixAt).toBe(T0 + 5 * 60 * MINUTE - TRACKER_FUTURE_STATE_MS - 1);
    // A reading a little late (a delivery delay) is still only stale.
    const late = run([fix(HERE, T0 + 5 * 60 * MINUTE - MINUTE)], [A], ahead.state);
    expect(late.state).toEqual(ahead.state);
  });
});
