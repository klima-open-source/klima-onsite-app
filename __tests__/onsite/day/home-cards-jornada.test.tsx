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
import { buttonLabels, render } from '../../../test-support/screen';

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

function labels(hours: Jornada | null): string[] {
  const renderer = render(
    <HomeCards
      attendance={ANA}
      jornada={hours}
      snapshot={QUIET}
      resolved={[]}
      disabled={false}
      onOpenJornada={jest.fn()}
      onOpenAvisos={jest.fn()}
      onOpenRecord={jest.fn()}
    />,
  );
  return buttonLabels(renderer);
}

function jornada(marks: DayMark[], now = '15:10'): Jornada {
  return jornadaOf({ marks, today: WED, now: new Date(`${WED}T${now}:00-05:00`) });
}

describe('the home cards, with the hours of this phone', () => {
  it('the Jornada card: the entry and how long so far', () => {
    expect(labels(jornada([mark(MarkKind.ENTRADA, WED, '07:02')]))).toContain(
      'Jornada. Entrada 7:02 a. m. · llevas 8 h 08 min',
    );
  });

  it('no marks today: the card keeps the line it had', () => {
    expect(labels(jornada([]))).toContain('Jornada. Perfil: Ana');
    expect(labels(null)).toContain('Jornada. Perfil: Ana');
  });

  it('«Mi registro» shows the month’s estimated overtime only once a day has entry and exit', () => {
    expect(
      labels(
        jornada([
          mark(MarkKind.ENTRADA, '2026-12-01', '07:00'),
          mark(MarkKind.SALIDA, '2026-12-01', '17:30'),
        ]),
      ),
    ).toContain('Mi registro. Tiempo extra estimado en diciembre: 2 h 30 min');
    expect(labels(jornada([mark(MarkKind.ENTRADA, WED, '07:00')]))).toContain(
      'Mi registro. Lo que registra la app y tu cuenta',
    );
    expect(labels(null)).toContain(
      'Mi registro. Lo que registra la app y tu cuenta',
    );
  });
});
