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
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { buttonLabels, render, rerender } from '../../../test-support/screen';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const WED = '2026-12-02';
const mark = (kind: MarkKind, date: string, time: string): DayMark => ({
  kind,
  at: `${date}T${time}:00-05:00`,
  sent: true,
});
const QUIET: OutboxSnapshot = {
  pendingMine: 0,
  sendingNow: false,
  lastError: null,
  othersWaiting: 0,
  countsKnown: true,
};
const ANA: AttendanceSummary = {
  profiles: 1,
  ownerPersonaId: 1,
  ownerName: 'Ana',
  waiting: 0,
};

function cards(hours: Jornada | null, attendance: AttendanceSummary = ANA) {
  return (
    <HomeCards
      attendance={attendance}
      jornada={hours}
      snapshot={QUIET}
      resolved={[]}
      disabled={false}
      onOpenJornada={jest.fn()}
      onOpenAvisos={jest.fn()}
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
  'Mi registro. Tiempo extra estimado de Ana en diciembre: 2 h 30 min. Con las marcas de este teléfono. Lo aprueba tu líder.';
const PLAIN_RECORD = 'Mi registro. Lo que registra la app y tu cuenta';

describe('the home cards, with the hours of this phone — always whose', () => {
  it('the Jornada card names whose hours they are: the entry and how long so far', () => {
    expect(labels(jornada([mark(MarkKind.ENTRADA, WED, '07:02')]))).toContain(
      'Jornada de Ana. Entrada 7:02 a. m. · llevas 8 h 08 min',
    );
  });

  it('the current profile is not the signed-in person: the card says it is Juan’s day', () => {
    expect(
      labels(jornada([mark(MarkKind.ENTRADA, WED, '07:02')]), {
        ...ANA,
        ownerName: 'Juan Pérez',
      }),
    ).toContain('Jornada de Juan Pérez. Entrada 7:02 a. m. · llevas 8 h 08 min');
  });

  it('hours nobody can be named for are not shown', () => {
    expect(
      labels(jornada([mark(MarkKind.ENTRADA, WED, '07:02')]), {
        ...ANA,
        ownerName: null,
      }),
    ).toContain('Jornada. Marca tu entrada y tu salida');
  });

  it('no marks today: the card keeps the line it had', () => {
    expect(labels(jornada([]))).toContain('Jornada. Perfil: Ana');
    expect(labels(null)).toContain('Jornada. Perfil: Ana');
  });

  it('one profile: «Mi registro» shows the month’s estimated overtime, named, once a day has entry and exit', () => {
    expect(labels(jornada(COMPLETE))).toContain(NAMED_NUMBER);
    expect(labels(jornada([mark(MarkKind.ENTRADA, WED, '07:00')]))).toContain(
      PLAIN_RECORD,
    );
    expect(labels(null)).toContain(PLAIN_RECORD);
  });

  it('two profiles on the phone: no number on «Mi registro»', () => {
    const shown = labels(jornada(COMPLETE), { ...ANA, profiles: 2 });
    expect(shown).toContain(PLAIN_RECORD);
    expect(shown.some(label => /\d+ (h|min)/.test(label) && label.startsWith('Mi registro'))).toBe(
      false,
    );
  });

  it('after enrolling a second person, the home stops showing the number', () => {
    const renderer = render(cards(jornada(COMPLETE)));
    expect(buttonLabels(renderer)).toContain(NAMED_NUMBER);
    rerender(renderer, cards(jornada(COMPLETE), { ...ANA, profiles: 2 }));
    expect(buttonLabels(renderer)).not.toContain(NAMED_NUMBER);
    expect(buttonLabels(renderer)).toContain(PLAIN_RECORD);
  });
});
