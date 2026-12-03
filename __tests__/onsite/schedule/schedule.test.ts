/**
 * @jest-environment node
 */
import { milestoneStatus } from '~/features/schedule/progress';
import { MilestoneStatus } from '~/features/schedule/types';
import type { MilestoneProgress } from '~/features/schedule/types';
import {
  ActivityState,
  arrivalDayOf,
  CARD_MAX_LINES,
  dataDateLine,
  scheduleCardOf,
  ScheduleCardState,
  scheduleScreenOf,
  supplyWords,
} from '../../../src/onsite/schedule/schedule';
import type { ScheduleInput } from '../../../src/onsite/schedule/schedule';
import type { ScheduleCopy } from '../../../src/onsite/schedule/schedule-store';

const TODAY = '2026-12-03';
/** 10:00 in Bogotá on the 2nd. */
const YESTERDAY_READ = '2026-12-02T15:00:00.000Z';

function milestone(
  name: string,
  progress: number | null,
  expected: number | null,
  delayed = false,
): MilestoneProgress {
  return {
    name,
    progress,
    expected,
    delta: progress !== null && expected !== null ? progress - expected : null,
    status: milestoneStatus(progress, expected),
    plannedEnd: '2026-12-10',
    projectedEnd: delayed ? '2027-01-05' : null,
    delayed,
  };
}

function copy(
  milestones: MilestoneProgress[],
  over: Partial<ScheduleCopy['schedule']> = {},
): ScheduleCopy {
  return {
    schedule: {
      projectId: 'p1',
      progress: 61.5,
      milestones,
      activities: [],
      plannedOperationDate: null,
      supplies: [],
      syncedAt: YESTERDAY_READ,
      ...over,
    },
    fetchedAt: '2026-12-03T14:00:00.000Z',
  };
}

function input(over: Partial<ScheduleInput> = {}): ScheduleInput {
  return { enabled: true, copy: null, settled: true, today: TODAY, ...over };
}

describe('the card «Cómo va la obra»', () => {
  it('says each milestone in words, the most behind first, with the date of the data', () => {
    const view = scheduleCardOf(
      input({
        copy: copy([
          milestone('Cableado', 25, 50),
          milestone('Montaje', 40, 41),
          milestone('Hincado', 70, 55),
        ]),
      }),
    );
    expect(view).toMatchObject({
      state: ScheduleCardState.SHOWN,
      lines: ['Cableado: va atrás', 'Montaje: al día', 'Hincado: va adelante'],
      dateLine: 'Datos de ayer',
    });
  });

  it('never shows more than three lines', () => {
    const many = ['A', 'B', 'C', 'D', 'E'].map(name => milestone(name, 0, 90));
    const { lines } = scheduleCardOf(input({ copy: copy(many) }));
    expect(lines).toHaveLength(CARD_MAX_LINES);
    expect(CARD_MAX_LINES).toBe(3);
  });

  it('a milestone with no plan is left out of the card: it is never said to be behind', () => {
    const { lines } = scheduleCardOf(
      input({
        copy: copy([
          milestone('Hincado', 0, null),
          milestone('Montaje', 50, 50),
        ]),
      }),
    );
    expect(lines).toEqual(['Montaje: al día']);
  });

  it('with nothing to compare it says the overall progress, small, and not a verdict', () => {
    const { lines } = scheduleCardOf(
      input({ copy: copy([milestone('Hincado', 0, null)]) }),
    );
    expect(lines).toEqual(['Avance de la obra: 62 %']);
  });

  it('nothing to say at all is «todavía no hay cronograma», not a blank card', () => {
    expect(
      scheduleCardOf(
        input({ copy: copy([], { progress: null, syncedAt: null }) }),
      ).state,
    ).toBe(ScheduleCardState.EMPTY);
    expect(
      scheduleCardOf(input({ copy: copy([], { progress: null }) })).state,
    ).toBe(ScheduleCardState.EMPTY);
  });

  it('is quiet while the first answer has not come, and not there if it never will (no signal, nothing kept)', () => {
    expect(scheduleCardOf(input({ settled: false })).state).toBe(
      ScheduleCardState.LOADING,
    );
    expect(scheduleCardOf(input({ settled: true })).state).toBe(
      ScheduleCardState.HIDDEN,
    );
  });

  it('is hidden for a person without an obra, whatever the phone holds', () => {
    expect(
      scheduleCardOf(
        input({ enabled: false, copy: copy([milestone('A', 1, 90)]) }),
      ).state,
    ).toBe(ScheduleCardState.HIDDEN);
  });

  it('shows the copy of the phone while the ask is still out', () => {
    const view = scheduleCardOf(
      input({ settled: false, copy: copy([milestone('Montaje', 50, 50)]) }),
    );
    expect(view.state).toBe(ScheduleCardState.SHOWN);
  });

  it('never judges the person: the words are about the obra', () => {
    const text = scheduleCardOf(
      input({ copy: copy([milestone('Hincado', 10, 90)]) }),
    ).lines.join(' ');
    expect(text).toBe('Hincado: va atrás');
    expect(text).not.toMatch(/\b(tú|usted|tu |su )/i);
  });
});

describe('the date of the data', () => {
  it('today, yesterday, the day itself up to three days, and plainly «sin actualizar» after that', () => {
    expect(dataDateLine('2026-12-03T13:00:00.000Z', TODAY)).toBe(
      'Datos de hoy',
    );
    expect(dataDateLine(YESTERDAY_READ, TODAY)).toBe('Datos de ayer');
    expect(dataDateLine('2026-12-01T15:00:00.000Z', TODAY)).toBe(
      'Datos del 1 de diciembre',
    );
    expect(dataDateLine('2026-11-30T15:00:00.000Z', TODAY)).toBe(
      'Datos del 30 de noviembre',
    );
    expect(dataDateLine('2026-11-29T15:00:00.000Z', TODAY)).toBe(
      'Sin actualizar desde el 29 de noviembre',
    );
  });

  it('counts the Bogotá day, not the UTC one: 9 pm there is already the next day in UTC', () => {
    // 2026-12-03 02:00 UTC is 21:00 of the 2nd in Bogotá.
    expect(dataDateLine('2026-12-03T02:00:00.000Z', TODAY)).toBe(
      'Datos de ayer',
    );
  });

  it('a date in the future (a phone clock behind) is today, not a made-up age', () => {
    expect(dataDateLine('2026-12-05T15:00:00.000Z', TODAY)).toBe(
      'Datos de hoy',
    );
  });
});

describe('the screen', () => {
  it('lists every milestone, the no-plan one too, with its bar and its words', () => {
    const view = scheduleScreenOf({
      ...input({
        copy: copy([
          milestone('Cableado', 25, 50),
          milestone('Hincado', 70, 55),
          milestone('Puesta a tierra', 5, null),
        ]),
      }),
      fresh: true,
    });
    expect(view.state).toBe(ScheduleCardState.SHOWN);
    expect(view.overall).toBe('Avance de la obra: 62 %');
    expect(view.dateLine).toBe('Datos de ayer');
    expect(view.savedLine).toBeNull();
    expect(view.rows.map(row => [row.name, row.statusWord])).toEqual([
      ['Cableado', 'va atrás'],
      ['Hincado', 'va adelante'],
      ['Puesta a tierra', 'sin plan para comparar'],
    ]);
    expect(view.rows[0]).toMatchObject({
      done: 25,
      expected: 50,
      doneText: 'Hecho 25 %',
      expectedText: 'Esperado 50 %',
    });
    expect(view.rows[2]).toMatchObject({ expected: null, expectedText: null });
  });

  it('keeps a bar inside its track whatever Solarverso says', () => {
    const [row] = scheduleScreenOf({
      ...input({ copy: copy([milestone('A', 130, -5)]) }),
      fresh: true,
    }).rows;
    expect([row?.done, row?.expected]).toEqual([100, 0]);
  });

  it('says plainly that what it shows is the copy of the phone when it is not this session’s answer', () => {
    const view = scheduleScreenOf({
      ...input({ copy: copy([milestone('A', 50, 50)]) }),
      fresh: false,
    });
    expect(view.savedLine).toBe(
      'Guardado en el teléfono. Se actualiza cuando haya señal.',
    );
  });

  it('says the date plainly when the data are old', () => {
    const view = scheduleScreenOf({
      ...input({
        copy: copy([milestone('A', 50, 50)], {
          syncedAt: '2026-11-27T15:00:00.000Z',
        }),
      }),
      fresh: true,
    });
    expect(view.dateLine).toBe('Sin actualizar desde el 27 de noviembre');
  });

  it('answers «todavía no hay cronograma» for an obra without one, and loading quietly', () => {
    expect(
      scheduleScreenOf({
        ...input({ copy: copy([], { progress: null, syncedAt: null }) }),
        fresh: true,
      }),
    ).toMatchObject({
      state: ScheduleCardState.EMPTY,
      emptyLine: 'Todavía no hay cronograma de esta obra.',
      rows: [],
    });
    expect(
      scheduleScreenOf({ ...input({ settled: false }), fresh: false }).state,
    ).toBe(ScheduleCardState.LOADING);
  });

  it('a no-plan milestone is never «behind»', () => {
    const [row] = scheduleScreenOf({
      ...input({ copy: copy([milestone('A', 0, null)]) }),
      fresh: true,
    }).rows;
    expect(row?.status).toBe(MilestoneStatus.NO_PLAN);
    expect(row?.statusWord).not.toBe('va atrás');
  });
});

const ACTIVITIES = [
  { name: 'Obra civil', edt: '6.1.1', progress: 100 },
  { name: 'Cimentaciones', edt: '6.1.6', progress: 39 },
  { name: 'Montaje de estructura', edt: '6.1.7', progress: 12.5 },
  { name: 'Instalación DC', edt: '6.3.2', progress: 0 },
];
const SUPPLIES = [
  {
    name: 'Inversores',
    text: 'Buscando Booking, llegada al proyecto 2026-12-17',
  },
  { name: 'Paneles', text: 'En zona franca, llegada al proyecto 2026-12-04' },
  { name: 'Shelter', text: 'Booking, sin fecha de llegada definida' },
  { name: 'Tracker', text: 'En campo, llegada al proyecto 2026-11-20' },
];

function withReport(milestones: MilestoneProgress[]): ScheduleCopy {
  const base = copy(milestones);
  return {
    ...base,
    schedule: {
      ...base.schedule,
      activities: ACTIVITIES,
      supplies: SUPPLIES,
      plannedOperationDate: '2027-03-04',
    },
  };
}

describe('the card with the activities and the supplies', () => {
  it('says the milestone and then the activity that is moving: the first, in order, between 1 and 99 %', () => {
    const view = scheduleCardOf(
      input({ copy: withReport([milestone('Cableado', 25, 50)]) }),
    );
    expect(view.lines).toEqual([
      'Cableado: va atrás',
      'En marcha: Cimentaciones (39 %)',
    ]);
    expect(view.lines.length).toBeLessThanOrEqual(CARD_MAX_LINES);
  });

  it('a done activity and one not begun are not «moving»; with none moving there is no second line', () => {
    const only = (progress: number) =>
      scheduleCardOf(
        input({
          copy: {
            ...withReport([milestone('Cableado', 25, 50)]),
            schedule: {
              ...withReport([milestone('Cableado', 25, 50)]).schedule,
              activities: [{ name: 'X', edt: '1', progress }],
            },
          },
        }),
      ).lines;
    expect(only(0)).toEqual(['Cableado: va atrás']);
    expect(only(100)).toEqual(['Cableado: va atrás']);
    expect(only(1)).toEqual(['Cableado: va atrás', 'En marcha: X (1 %)']);
    expect(only(99)).toEqual(['Cableado: va atrás', 'En marcha: X (99 %)']);
  });

  it('on the storekeeper’s home the next supply with a date, not a past one, takes the second line', () => {
    const view = scheduleCardOf(
      input({
        copy: withReport([milestone('Cableado', 25, 50)]),
        showSupplies: true,
      }),
    );
    expect(view.lines).toEqual([
      'Cableado: va atrás',
      'Llega: Paneles, 4 de diciembre',
    ]);
  });

  it('with no supply to wait for (no date, or only past ones) the storekeeper gets the activity line like anyone', () => {
    const base = withReport([milestone('Cableado', 25, 50)]);
    const lines = scheduleCardOf(
      input({
        copy: {
          ...base,
          schedule: {
            ...base.schedule,
            supplies: [SUPPLIES[2]!, SUPPLIES[3]!],
          },
        },
        showSupplies: true,
      }),
    ).lines;
    expect(lines).toEqual([
      'Cableado: va atrás',
      'En marcha: Cimentaciones (39 %)',
    ]);
  });

  it('«va atrás» when Solarverso says the milestone is delayed, even within the margin; never otherwise', () => {
    const line = (delayed: boolean) =>
      scheduleCardOf(
        input({ copy: copy([milestone('Hincado', 50, 50, delayed)]) }),
      ).lines[0];
    expect(line(true)).toBe('Hincado: va atrás');
    expect(line(false)).toBe('Hincado: al día');
    // Delayed with nothing to compare is still Solarverso's word, but a milestone with no numbers and no flag is not.
    expect(
      scheduleCardOf(input({ copy: copy([milestone('Hincado', 0, null)]) }))
        .lines[0],
    ).toBe('Avance de la obra: 62 %');
  });

  it('a schedule with only activities has something to say', () => {
    const view = scheduleCardOf(
      input({
        copy: {
          ...withReport([]),
          schedule: { ...withReport([]).schedule, progress: null },
        },
      }),
    );
    expect(view.state).toBe(ScheduleCardState.SHOWN);
    expect(view.lines).toEqual(['En marcha: Cimentaciones (39 %)']);
  });
});

describe('the screen with the activities and the supplies', () => {
  const screen = scheduleScreenOf({
    ...input({ copy: withReport([milestone('Cableado', 25, 50, true)]) }),
    fresh: true,
  });

  it('lists every activity in order, marking the done ones and leaving the ones not begun quiet', () => {
    expect(
      screen.activities.map(row => [row.name, row.state, row.label]),
    ).toEqual([
      ['Obra civil', ActivityState.DONE, 'Listo'],
      ['Cimentaciones', ActivityState.MOVING, '39 %'],
      ['Montaje de estructura', ActivityState.MOVING, '13 %'],
      ['Instalación DC', ActivityState.NOT_STARTED, '0 %'],
    ]);
  });

  it('lists the supplies as Solarverso says them, by name', () => {
    expect(screen.supplies).toEqual([
      {
        name: 'Inversores',
        text: 'Buscando Booking · llega el 17 de diciembre',
      },
      { name: 'Paneles', text: 'En zona franca · llega el 4 de diciembre' },
      // No arrival date recognised: the text as it came.
      { name: 'Shelter', text: 'Booking, sin fecha de llegada definida' },
      { name: 'Tracker', text: 'En campo · llegada el 20 de noviembre' },
    ]);
  });

  it('says the planned end and the projected end of the milestone, and the operation date', () => {
    expect(screen.rows[0]?.dateLines).toEqual([
      'Fin planeado: 10 de diciembre',
      'Fin proyectado: 5 de enero de 2027',
    ]);
    expect(screen.rows[0]?.statusWord).toBe('va atrás');
    expect(screen.operationLine).toBe('Operación estimada: 4 de marzo de 2027');
  });

  it('without the report it lists no activity and no supply, and says nothing about them', () => {
    const plain = scheduleScreenOf({
      ...input({ copy: copy([milestone('A', 50, 50)]) }),
      fresh: true,
    });
    expect([plain.activities, plain.supplies, plain.operationLine]).toEqual([
      [],
      [],
      null,
    ]);
  });
});

describe('the arrival of a supply', () => {
  it.each([
    ['llegada al proyecto 2026-12-04', '2026-12-04'],
    ['En zona franca, Llegada al proyecto 2026-12-04', '2026-12-04'],
    ['LLEGADA AL PROYECTO 2026-12-04', '2026-12-04'],
    ['llegada estimada: 2026-12-04', '2026-12-04'],
    // A dispatch date before the arrival is not the arrival.
    ['Despacho 2026-11-28 · llegada al proyecto 2026-12-04', '2026-12-04'],
    // An order date after it neither.
    ['llegada al proyecto 2026-12-04 · pedido 2026-12-20', '2026-12-04'],
    // Two dates, none after «llegada».
    ['Despacho 2026-11-28, pedido 2026-12-20', null],
    ['Booking, sin fecha de llegada definida', null],
    ['llegada al proyecto 2026-13-45', null],
    ['llegada al proyecto 2026-02-30', null],
    ['2026-12-04', null],
    ['', null],
  ])('%j -> %j', (text, day) => {
    expect(arrivalDayOf(text)).toBe(day);
  });

  function lineFor(texts: string[], showSupplies = true) {
    const base = copy([milestone('Cableado', 25, 50)]);
    return scheduleCardOf(
      input({
        copy: {
          ...base,
          schedule: {
            ...base.schedule,
            supplies: texts.map((text, i) => ({ name: `S${i}`, text })),
          },
        },
        showSupplies,
      }),
    ).lines[1];
  }

  it('the storekeeper’s next supply is the nearest arrival from today on, whatever the order they come in', () => {
    expect(
      lineFor([
        'llegada al proyecto 2026-12-17',
        'llegada al proyecto 2026-12-04',
        'llegada al proyecto 2026-11-20',
      ]),
    ).toBe('Llega: S1, 4 de diciembre');
    expect(lineFor(['llegada al proyecto 2026-12-03'])).toBe(
      'Llega: S0, 3 de diciembre',
    );
  });

  it('never says «Llega» for a past arrival, a supply with no arrival date, or a false date', () => {
    for (const text of [
      'llegada al proyecto 2026-12-02',
      'Despacho 2026-12-20',
      'llegada al proyecto 2026-13-45',
      'Booking, sin fecha de llegada definida',
    ]) {
      expect(lineFor([text])).toBeUndefined();
    }
  });

  it('a date of the plan that does not exist is left out of the screen, not shown as «Invalid Date»', () => {
    const base = copy([
      { ...milestone('A', 50, 50), plannedEnd: '2026-13-45' },
    ]);
    const screen = scheduleScreenOf({
      ...input({
        copy: {
          ...base,
          schedule: { ...base.schedule, plannedOperationDate: '2026-99-99' },
        },
      }),
      fresh: true,
    });
    expect(screen.rows[0]?.dateLines).toEqual([]);
    expect(screen.operationLine).toBeNull();
  });
});

describe('a supply in words', () => {
  const TODAY_2026 = '2026-12-03';
  it.each([
    [
      'En zona franca, llegada al proyecto 2026-12-17',
      'En zona franca · llega el 17 de diciembre',
    ],
    ['llegada al proyecto 2026-12-17', 'llega el 17 de diciembre'],
    [
      'En zona franca, llegada al proyecto 2026-12-03',
      'En zona franca · llega el 3 de diciembre',
    ],
    // Another year: the year is said.
    [
      'Booking, llegada al proyecto 2027-01-09',
      'Booking · llega el 9 de enero de 2027',
    ],
    // Past: the date, with no claim that it came.
    [
      'En campo, llegada al proyecto 2026-11-20',
      'En campo · llegada el 20 de noviembre',
    ],
    // Something after the date stays.
    [
      'En zona franca, llegada al proyecto 2026-12-17 (tentativa)',
      'En zona franca · llega el 17 de diciembre · (tentativa)',
    ],
    // Dispatch date first, arrival after.
    [
      'Despacho 2026-11-28, llegada al proyecto 2026-12-04',
      'Despacho 2026-11-28 · llega el 4 de diciembre',
    ],
    // No arrival date, or a false one: as it came.
    [
      'Booking, sin fecha de llegada definida',
      'Booking, sin fecha de llegada definida',
    ],
    ['llegada al proyecto 2026-13-45', 'llegada al proyecto 2026-13-45'],
    ['Despacho 2026-12-17', 'Despacho 2026-12-17'],
  ])('%j -> %j', (text, words) => {
    expect(supplyWords(text, TODAY_2026)).toBe(words);
  });

  it('counts the year by the Bogotá day it is today', () => {
    expect(supplyWords('llegada al proyecto 2027-01-02', '2026-12-31')).toBe(
      'llega el 2 de enero de 2027',
    );
    expect(supplyWords('llegada al proyecto 2027-01-02', '2027-01-01')).toBe(
      'llega el 2 de enero',
    );
  });

  it('the card’s supply line says the date in words too, with the year when it is not this one', () => {
    const base = copy([milestone('Cableado', 25, 50)]);
    const row = scheduleCardOf(
      input({
        copy: {
          ...base,
          schedule: {
            ...base.schedule,
            supplies: [
              { name: 'Paneles', text: 'llegada al proyecto 2027-01-09' },
            ],
          },
        },
        showSupplies: true,
      }),
    ).rows[1];
    expect(row).toEqual({
      label: 'Llega: Paneles',
      value: '9 de enero de 2027',
      text: 'Llega: Paneles, 9 de enero de 2027',
    });
  });
});

describe('the card’s rows', () => {
  it('each item is a name and a short value kept apart, with the whole text for a screen reader', () => {
    const view = scheduleCardOf(
      input({ copy: withReport([milestone('Cableado', 25, 50)]) }),
    );
    expect(view.rows).toEqual([
      { label: 'Cableado', value: 'va atrás', text: 'Cableado: va atrás' },
      {
        label: 'En marcha: Cimentaciones',
        value: '39 %',
        text: 'En marcha: Cimentaciones (39 %)',
      },
    ]);
    expect(view.lines).toEqual(view.rows.map(row => row.text));
  });
});
