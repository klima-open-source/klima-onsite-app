/**
 * @jest-environment node
 */
import React from 'react';
import { MarkKind } from '../../../src/day/types';
import type { DayMark } from '../../../src/day/types';
import { jornadaOf } from '../../../src/day/month-overtime';
import { JornadaView } from '../../../src/onsite/day/JornadaScreen';
import type { AttendanceSummary } from '../../../src/onsite/home/casa';
import {
  buttonLabels,
  press,
  render,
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

function screen(
  marks: DayMark[] | null,
  options: { now?: string; attendance?: AttendanceSummary | null } = {},
) {
  const onMark = jest.fn();
  const onBack = jest.fn();
  const jornada =
    marks === null
      ? null
      : jornadaOf({
          marks,
          today: WED,
          now: new Date(`${WED}T${options.now ?? '16:12'}:00-05:00`),
        });
  const renderer = render(
    <JornadaView
      jornada={jornada}
      today={WED}
      attendance={options.attendance === undefined ? ANA : options.attendance}
      onMark={onMark}
      onBack={onBack}
    />,
  );
  return { renderer, onMark, onBack, texts: textsOf(renderer) };
}

const RUNNING = [
  mark(MarkKind.ENTRADA, '2026-12-01', '07:00'),
  mark(MarkKind.SALIDA, '2026-12-01', '17:30'),
  mark(MarkKind.ENTRADA, WED, '07:00'),
];

describe('«Jornada»', () => {
  it('the screen says the hours are from this phone', () => {
    expect(screen(RUNNING).texts).toContain('Con las marcas de este teléfono.');
    expect(screen([]).texts).toContain('Con las marcas de este teléfono.');
  });

  it('today: the entry, the exit to come, the hours so far and the estimated extra with who approves it', () => {
    const { texts, renderer } = screen(RUNNING);
    expect(texts).toEqual(
      expect.arrayContaining([
        'Jornada',
        'Miércoles 2 de diciembre',
        'Entrada',
        '7:00 a. m.',
        'Salida',
        'Pendiente',
        'Llevas 9 h 12 min desde tu entrada.',
        'Tiempo extra estimado: 1 h 12 min.',
        'Lo aprueba tu líder.',
      ]),
    );
    expect(buttonLabels(renderer)).toContain('MARCAR SALIDA');
  });

  it('the month’s estimated overtime, from the days with entry and exit, with who approves it', () => {
    const { texts } = screen(RUNNING);
    const at = texts.indexOf('Tiempo extra estimado este mes');
    expect(at).toBeGreaterThan(-1);
    expect(texts.slice(at, at + 3)).toEqual([
      'Tiempo extra estimado este mes',
      '2 h 30 min',
      'Lo aprueba tu líder.',
    ]);
  });

  it('no day with entry and exit this month: no month figure at all', () => {
    const { texts } = screen([mark(MarkKind.ENTRADA, WED, '07:00')]);
    expect(texts).not.toContain('Tiempo extra estimado este mes');
  });

  it('below eight hours there is no extra, and no «Lo aprueba tu líder.» without a figure', () => {
    const { texts } = screen([mark(MarkKind.ENTRADA, WED, '07:00')], {
      now: '12:10',
    });
    expect(texts).toContain('Llevas 5 h 10 min desde tu entrada.');
    expect(texts.some(text => text.startsWith('Tiempo extra'))).toBe(false);
    expect(texts).not.toContain('Lo aprueba tu líder.');
  });

  it('the week, Monday to Sunday, each day told to a screen reader', () => {
    const { renderer, texts } = screen(RUNNING);
    expect(texts).toContain('Esta semana');
    const days = renderer.root
      .findAll(
        node =>
          typeof node.type === 'string' &&
          node.props.accessible === true &&
          typeof node.props.accessibilityLabel === 'string' &&
          /^[a-záéíóú]+: /.test(node.props.accessibilityLabel),
      )
      .map(node => node.props.accessibilityLabel);
    expect(days).toEqual([
      'lunes: sin marcas',
      'martes: entrada y salida',
      'miércoles: sin completar',
      'jueves: sin marcas',
      'viernes: sin marcas',
      'sábado: sin marcas',
      'domingo: sin marcas',
    ]);
  });

  it('a closed day: both times, the day’s total, and MARCAR without a guess', () => {
    const { texts, renderer } = screen(
      [mark(MarkKind.ENTRADA, WED, '07:00'), mark(MarkKind.SALIDA, WED, '17:28')],
      { now: '18:00' },
    );
    expect(texts).toEqual(
      expect.arrayContaining([
        '7:00 a. m.',
        '5:28 p. m.',
        'Tu jornada de hoy: 10 h 28 min.',
        'Tiempo extra estimado: 2 h 28 min.',
      ]),
    );
    expect(buttonLabels(renderer)).toContain('MARCAR');
  });

  it('MARCAR opens attendance; the arrow goes back', () => {
    const { renderer, onMark, onBack } = screen([]);
    press(renderer, 'MARCAR ENTRADA');
    expect(onMark).toHaveBeenCalledTimes(1);
    press(renderer, 'Volver');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('nothing known of the marks: no hours, no cards of today, only MARCAR', () => {
    const { texts, renderer } = screen(null, { attendance: null });
    expect(texts).not.toContain('Entrada');
    expect(texts.some(text => /\d+ (h|min)/.test(text))).toBe(false);
    expect(buttonLabels(renderer)).toContain('MARCAR');
  });

  it('no face enrolled yet: it says so, and MARCAR is where to start', () => {
    const { texts, renderer } = screen(null, {
      attendance: { ...ANA, profiles: 0, ownerPersonaId: null, ownerName: null },
    });
    expect(texts).toContain('Inscribe tu cara para marcar');
    expect(buttonLabels(renderer)).toContain('MARCAR');
  });

  it('marks waiting to go out, and whose profile it is on a shared phone', () => {
    const { texts } = screen(RUNNING, {
      attendance: { ...ANA, profiles: 2, waiting: 1 },
    });
    expect(texts).toEqual(
      expect.arrayContaining(['1 marca por enviar', 'Perfil: Ana']),
    );
    expect(screen(RUNNING).texts).not.toContain('Perfil: Ana');
  });
});
