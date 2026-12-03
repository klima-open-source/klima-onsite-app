/**
 * @jest-environment node
 */
import { milestoneStatus } from '~/features/schedule/progress';
import { MilestoneStatus } from '~/features/schedule/types';
import type { MilestoneProgress } from '~/features/schedule/types';
import {
  CARD_MAX_LINES,
  dataDateLine,
  scheduleCardOf,
  ScheduleCardState,
  scheduleScreenOf,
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
): MilestoneProgress {
  return {
    name,
    progress,
    expected,
    delta: progress !== null && expected !== null ? progress - expected : null,
    status: milestoneStatus(progress, expected),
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
    expect(view).toEqual({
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
