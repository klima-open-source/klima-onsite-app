/**
 * @jest-environment node
 */
import { MarkKind } from '../../src/day/types';
import type { DayMark } from '../../src/day/types';
import {
  DayStatus,
  formatDuration,
  jornadaOf,
  marksRange,
} from '../../src/day/month-overtime';

/** A mark as the bridge gives it: Bogotá wall time. */
function mark(kind: MarkKind, date: string, time: string): DayMark {
  return { kind, at: `${date}T${time}:00-05:00`, sent: true };
}
const entry = (date: string, time: string) =>
  mark(MarkKind.ENTRADA, date, time);
const exit = (date: string, time: string) => mark(MarkKind.SALIDA, date, time);
const bogota = (date: string, time: string) =>
  new Date(`${date}T${time}:00-05:00`);

// 2026-12-02 is a Wednesday: its week starts on Monday 30 November, in the month before.
const WED = '2026-12-02';
// 2026-12-10 is a Thursday: its week runs from Monday 7 to Sunday 13 December.
const THU = '2026-12-10';

describe('today', () => {
  it.each([
    {
      name: 'no marks: nothing to count',
      marks: [],
      now: '15:10',
      expected: {
        entryAt: null,
        exitAt: null,
        minutes: null,
        running: false,
        extraMinutes: 0,
        status: DayStatus.NONE,
      },
    },
    {
      name: 'an entry and no exit runs until now, below eight hours without extra',
      marks: [entry(WED, '07:00')],
      now: '12:00',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: null,
        minutes: 300,
        running: true,
        extraMinutes: 0,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'with an entry at 7:00, at 3:10 p. m. there are 10 minutes of estimated extra (UX B22)',
      marks: [entry(WED, '07:00')],
      now: '15:10',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: null,
        minutes: 490,
        running: true,
        extraMinutes: 10,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'an entry and an exit close the day',
      marks: [entry(WED, '07:00'), exit(WED, '17:30')],
      now: '18:00',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: `${WED}T17:30:00-05:00`,
        minutes: 630,
        running: false,
        extraMinutes: 150,
        status: DayStatus.COMPLETE,
      },
    },
    {
      name: 'an exit without an entry is shown but never counted',
      marks: [exit(WED, '17:00')],
      now: '18:00',
      expected: {
        entryAt: null,
        exitAt: `${WED}T17:00:00-05:00`,
        minutes: null,
        running: false,
        extraMinutes: 0,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'an exit before the first entry is ignored: the day is still running',
      marks: [exit(WED, '06:00'), entry(WED, '07:00')],
      now: '09:00',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: null,
        minutes: 120,
        running: true,
        extraMinutes: 0,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'running past sixteen hours shows no hours: an exit was surely missed',
      marks: [entry(WED, '00:30')],
      now: '23:00',
      expected: {
        entryAt: `${WED}T00:30:00-05:00`,
        exitAt: null,
        minutes: null,
        running: true,
        extraMinutes: 0,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'an entry the clock puts after now shows no hours',
      marks: [entry(WED, '10:00')],
      now: '09:00',
      expected: {
        entryAt: `${WED}T10:00:00-05:00`,
        exitAt: null,
        minutes: null,
        running: true,
        extraMinutes: 0,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'an exit, then another entry: back at work, running from the first entry',
      marks: [entry(WED, '07:00'), exit(WED, '12:00'), entry(WED, '13:00')],
      now: '16:00',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: null,
        minutes: 540,
        running: true,
        extraMinutes: 60,
        status: DayStatus.PARTIAL,
      },
    },
    {
      name: 'lunch marked out and in: the presence runs from the first entry to the last exit',
      marks: [
        entry(WED, '07:00'),
        exit(WED, '12:00'),
        entry(WED, '13:00'),
        exit(WED, '17:00'),
      ],
      now: '18:00',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: `${WED}T17:00:00-05:00`,
        minutes: 600,
        running: false,
        extraMinutes: 120,
        status: DayStatus.COMPLETE,
      },
    },
    {
      name: 'an entry marked twice counts from the first',
      marks: [entry(WED, '07:05'), entry(WED, '07:00'), exit(WED, '16:00')],
      now: '18:00',
      expected: {
        entryAt: `${WED}T07:00:00-05:00`,
        exitAt: `${WED}T16:00:00-05:00`,
        minutes: 540,
        running: false,
        extraMinutes: 60,
        status: DayStatus.COMPLETE,
      },
    },
  ])('$name', ({ marks, now, expected }) => {
    const { today } = jornadaOf({ marks, today: WED, now: bogota(WED, now) });
    expect(today).toEqual({ date: WED, ...expected });
  });

  it('no estimated extra on a Sunday, however long: the company settles it', () => {
    const sunday = '2026-12-06';
    const { today } = jornadaOf({
      marks: [entry(sunday, '06:00')],
      today: sunday,
      now: bogota(sunday, '17:00'),
    });
    expect(today).toMatchObject({ minutes: 660, running: true, extraMinutes: 0 });
  });

  it('a national holiday is like a Sunday: no estimated extra — and the month does not add it', () => {
    const holiday = '2026-12-08';
    const isHoliday = (date: string) => date === holiday;
    const { today, month } = jornadaOf({
      marks: [entry(holiday, '06:00'), exit(holiday, '18:00')],
      today: holiday,
      now: bogota(holiday, '19:00'),
      isHoliday,
    });
    expect(today).toMatchObject({ minutes: 720, extraMinutes: 0 });
    expect(month).toEqual({ completeDays: 1, extraMinutes: 0 });
    // The same day, told of no holiday, is an ordinary one.
    expect(
      jornadaOf({
        marks: [entry(holiday, '06:00'), exit(holiday, '18:00')],
        today: holiday,
        now: bogota(holiday, '19:00'),
      }).today.extraMinutes,
    ).toBe(240);
  });
});

describe('the month', () => {
  const marks: DayMark[] = [
    // The month before, in the same week as the first days: never in this month.
    entry('2026-11-30', '07:00'),
    exit('2026-11-30', '20:00'),
    // 10 h 30: 2 h 30 of extra.
    entry('2026-12-01', '07:00'),
    exit('2026-12-01', '17:30'),
    // Entry without an exit: not a complete day.
    entry('2026-12-02', '07:00'),
    // Exit without an entry: not a complete day.
    exit('2026-12-03', '17:00'),
    // Exactly the reference: complete, no extra.
    entry('2026-12-04', '07:00'),
    exit('2026-12-04', '15:00'),
    // Beyond sixteen hours: not plausible, not counted.
    entry('2026-12-05', '05:00'),
    exit('2026-12-05', '23:30'),
    // A Sunday: complete, but its extra is the company's to settle.
    entry('2026-12-06', '07:00'),
    exit('2026-12-06', '18:00'),
    // 11 h 12: 3 h 12 of extra.
    entry('2026-12-07', '06:30'),
    exit('2026-12-07', '17:42'),
    // Today, still running: counted once it has its exit.
    entry(THU, '07:00'),
  ];

  it('overtime of the month adds only days with entry and exit', () => {
    const { month } = jornadaOf({ marks, today: THU, now: bogota(THU, '19:00') });
    expect(month).toEqual({ completeDays: 4, extraMinutes: 150 + 192 });
  });

  it('today counts once it has its exit', () => {
    const { month } = jornadaOf({
      marks: [...marks, exit(THU, '18:00')],
      today: THU,
      now: bogota(THU, '19:00'),
    });
    expect(month).toEqual({
      completeDays: 5,
      extraMinutes: 150 + 192 + 180,
    });
  });

  it('nothing complete yet: no days and no extra', () => {
    const { month } = jornadaOf({
      marks: [entry(THU, '07:00')],
      today: THU,
      now: bogota(THU, '19:00'),
    });
    expect(month).toEqual({ completeDays: 0, extraMinutes: 0 });
  });
});

describe('the week', () => {
  it('runs from Monday to Sunday, each day by its marks; the days ahead are empty', () => {
    const { week } = jornadaOf({
      marks: [
        entry('2026-11-30', '07:00'),
        exit('2026-11-30', '17:00'),
        entry('2026-12-01', '07:00'),
        entry(WED, '07:00'),
      ],
      today: WED,
      now: bogota(WED, '10:00'),
    });
    expect(week.map(day => [day.date, day.status])).toEqual([
      ['2026-11-30', DayStatus.COMPLETE],
      ['2026-12-01', DayStatus.PARTIAL],
      [WED, DayStatus.PARTIAL],
      ['2026-12-03', DayStatus.NONE],
      ['2026-12-04', DayStatus.NONE],
      ['2026-12-05', DayStatus.NONE],
      ['2026-12-06', DayStatus.NONE],
    ]);
  });

  it('on a Sunday it is still the week that began on Monday', () => {
    const { week } = jornadaOf({
      marks: [],
      today: '2026-12-06',
      now: bogota('2026-12-06', '10:00'),
    });
    expect(week[0].date).toBe('2026-11-30');
    expect(week[6].date).toBe('2026-12-06');
  });
});

describe('what is read', () => {
  it.each([
    ['a week that began in the month before', WED, '2026-11-30'],
    ['a week inside the month', THU, '2026-12-01'],
    ['the first of the month, a Tuesday', '2026-12-01', '2026-11-30'],
    ['a Monday', '2026-12-07', '2026-12-01'],
  ])('%s: from whichever starts first, the week or the month', (_name, today, from) => {
    expect(marksRange(today)).toEqual({ from, to: today });
  });
});

describe('durations', () => {
  it.each([
    [0, '0 min'],
    [45, '45 min'],
    [480, '8 h'],
    [552, '9 h 12 min'],
    [65, '1 h 05 min'],
    [123, '2 h 03 min'],
  ])('%i minutes read «%s»', (minutes, text) => {
    expect(formatDuration(minutes)).toBe(text);
  });
});
