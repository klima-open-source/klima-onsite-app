/**
 * @jest-environment node
 */
import React from 'react';
import { MarkKind } from '../../../src/day/types';
import type { DayMark } from '../../../src/day/types';
import { jornadaOf } from '../../../src/day/month-overtime';
import type { Jornada } from '../../../src/day/month-overtime';
import { HomeCards } from '../../../src/onsite/home/HomeCards';
import type { AttendanceSummary } from '../../../src/onsite/home/casa';
import type { MonthOnTime } from '~/features/ranking/types';
import {
  buttonLabels,
  press,
  render,
  rerender,
  textsOf,
} from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const WED = '2026-12-02';
const mark = (kind: MarkKind, date: string, time: string): DayMark => ({
  kind,
  at: `${date}T${time}:00-05:00`,
  sent: true,
});
const ANA: AttendanceSummary = {
  profiles: 1,
  ownerPersonaId: 1,
  ownerName: 'Ana',
  waiting: 0,
};

function cards(
  hours: Jornada | null,
  attendance: AttendanceSummary = ANA,
  onTime: MonthOnTime | null = null,
) {
  return (
    <HomeCards
      attendance={attendance}
      jornada={hours}
      onTime={onTime}
      disabled={false}
      onOpenJornada={jest.fn()}
      onOpenRecord={jest.fn()}
    />
  );
}

function labels(
  hours: Jornada | null,
  attendance: AttendanceSummary = ANA,
): string[] {
  return buttonLabels(render(cards(hours, attendance)));
}

function jornada(marks: DayMark[], now = '15:10'): Jornada {
  return jornadaOf({ marks, today: WED, now: new Date(`${WED}T${now}:00-05:00`) });
}

const COMPLETE = [
  mark(MarkKind.ENTRADA, '2026-12-01', '07:00'),
  mark(MarkKind.SALIDA, '2026-12-01', '17:30'),
];
const NAMED_NUMBER =
  'Mi registro. Tiempo extra estimado de Ana en diciembre: 2 h 30 min.';

/** «Mi registro» is reached through the floating bar; the home draws its card only with numbers. */
const hasRecordCard = (shown: string[]) =>
  shown.some(label => label.startsWith('Mi registro'));

describe('the home cards, with the hours of this phone — always whose', () => {
  it('the Jornada pair names whose hours they are: the entry marked, the exit still to mark, how long so far', () => {
    const renderer = render(
      cards(jornada([mark(MarkKind.ENTRADA, WED, '07:02')])),
    );
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining(['Entrada. 7:02 a. m.', 'Salida. Marcar']),
    );
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Jornada de Ana',
        'Ana lleva 8 h 08 min desde su entrada.',
      ]),
    );
  });

  it('a closed day shows both times', () => {
    const shown = buttonLabels(
      render(
        cards(
          jornada([
            mark(MarkKind.ENTRADA, WED, '07:02'),
            mark(MarkKind.SALIDA, WED, '15:00'),
          ]),
        ),
      ),
    );
    expect(shown).toEqual(
      expect.arrayContaining(['Entrada. 7:02 a. m.', 'Salida. 3:00 p. m.']),
    );
  });

  it('the current profile is not the signed-in person: the pair says it is Juan’s day', () => {
    const renderer = render(
      cards(jornada([mark(MarkKind.ENTRADA, WED, '07:02')]), {
        ...ANA,
        ownerName: 'Juan Pérez',
      }),
    );
    expect(textsOf(renderer)).toContain('Jornada de Juan Pérez');
    expect(buttonLabels(renderer)).toContain('Entrada. 7:02 a. m.');
  });

  it('hours nobody can be named for are not shown: the neutral card the home always had', () => {
    const shown = labels(jornada([mark(MarkKind.ENTRADA, WED, '07:02')]), {
      ...ANA,
      ownerName: null,
    });
    expect(shown).toContain('Jornada. Marca tu entrada y tu salida');
    expect(shown.some(label => label.startsWith('Entrada'))).toBe(false);
  });

  it('no marks today: both pending, and the marks waiting to be sent said under them', () => {
    const renderer = render(cards(jornada([]), { ...ANA, waiting: 2 }));
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining(['Entrada. Marcar', 'Salida. Marcar']),
    );
    expect(textsOf(renderer)).toContain('2 marcas por enviar');
    expect(labels(null)).toEqual(
      expect.arrayContaining(['Entrada. Marcar', 'Salida. Marcar']),
    );
  });

  it('either card opens Jornada', () => {
    const onOpenJornada = jest.fn();
    const renderer = render(
      <HomeCards
        attendance={ANA}
        jornada={null}
        onTime={null}
        disabled={false}
        onOpenJornada={onOpenJornada}
        onOpenRecord={jest.fn()}
      />,
    );
    press(renderer, 'Entrada');
    press(renderer, 'Salida');
    expect(onOpenJornada).toHaveBeenCalledTimes(2);
  });

  it('one profile: «Mi registro» shows the month’s estimated overtime, named, once a day has entry and exit', () => {
    expect(labels(jornada(COMPLETE))).toContain(NAMED_NUMBER);
    expect(
      hasRecordCard(labels(jornada([mark(MarkKind.ENTRADA, WED, '07:00')]))),
    ).toBe(false);
    expect(hasRecordCard(labels(null))).toBe(false);
  });

  it('two profiles on the phone: no number, so no card', () => {
    expect(
      hasRecordCard(labels(jornada(COMPLETE), { ...ANA, profiles: 2 })),
    ).toBe(false);
  });

  it('after enrolling a second person, the home stops showing the number', () => {
    const renderer = render(cards(jornada(COMPLETE)));
    expect(buttonLabels(renderer)).toContain(NAMED_NUMBER);
    rerender(renderer, cards(jornada(COMPLETE), { ...ANA, profiles: 2 }));
    expect(hasRecordCard(buttonLabels(renderer))).toBe(false);
  });
});

describe('«Mi registro» with the month’s reports on time — hers, and only when there is a count', () => {
  const DECEMBER: MonthOnTime = { month: '2026-12', onTime: 38, expected: 40 };
  const ON_TIME = 'Reportes a tiempo en diciembre: 38 de 40.';

  it('the count first, then the named overtime, each on its line', () => {
    expect(
      buttonLabels(render(cards(jornada(COMPLETE), ANA, DECEMBER))),
    ).toContain(
      `Mi registro. ${ON_TIME}\nTiempo extra estimado de Ana en diciembre: 2 h 30 min.`,
    );
  });

  it('with two profiles on the phone, the count alone: the hours keep their rule', () => {
    const shown = buttonLabels(
      render(cards(jornada(COMPLETE), { ...ANA, profiles: 2 }, DECEMBER)),
    );
    expect(shown).toContain(`Mi registro. ${ON_TIME}`);
    expect(
      shown.some(
        label => /\d+ (h|min)/.test(label) && label.startsWith('Mi registro'),
      ),
    ).toBe(false);
  });

  it('nothing expected of her yet this month: no count, never «0 de 0», no card', () => {
    expect(
      hasRecordCard(
        buttonLabels(
          render(cards(null, ANA, { month: '2026-12', onTime: 0, expected: 0 })),
        ),
      ),
    ).toBe(false);
  });
});
