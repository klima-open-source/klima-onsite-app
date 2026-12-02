/**
 * @jest-environment node
 */
import { MarkKind } from '../../../src/day/types';
import type { DayMark } from '../../../src/day/types';
import { jornadaOf } from '../../../src/day/month-overtime';
import {
  cardLine,
  dateTitle,
  markLabel,
  recordLine,
  todayLines,
} from '../../../src/onsite/day/jornada-lines';

const WED = '2026-12-02';
const at = (time: string) => `${WED}T${time}:00-05:00`;
const entry = (time: string): DayMark => ({
  kind: MarkKind.ENTRADA,
  at: at(time),
  sent: true,
});
const exit = (time: string): DayMark => ({
  kind: MarkKind.SALIDA,
  at: at(time),
  sent: true,
});

function jornada(marks: DayMark[], now = '15:10', today = WED) {
  return jornadaOf({ marks, today, now: new Date(`${today}T${now}:00-05:00`) });
}

describe('the Jornada card', () => {
  it.each([
    ['no marks today: the card keeps its line', [], null],
    [
      'an entry: when, and how long so far',
      [entry('07:02')],
      'Entrada 7:02 a. m. · llevas 8 h 08 min',
    ],
    [
      'the day closed: the entry and the exit',
      [entry('07:02'), exit('17:10')],
      'Entrada 7:02 a. m. · salida 5:10 p. m.',
    ],
    ['an exit alone: only the exit', [exit('17:10')], 'Salida 5:10 p. m.'],
  ])('%s', (_name, marks, line) => {
    expect(cardLine(jornada(marks).today)).toBe(line);
  });

  it('an entry running past what is plausible: the entry alone, no hours', () => {
    expect(cardLine(jornada([entry('00:30')], '23:00').today)).toBe(
      'Entrada 12:30 a. m.',
    );
  });
});

describe('«Mi registro»: one real number, only when it exists', () => {
  it('no day with entry and exit this month: nothing', () => {
    expect(recordLine(jornada([entry('07:00')]))).toBeNull();
  });

  it('a complete day: the month’s estimated overtime, named as an estimate', () => {
    expect(
      recordLine(jornada([entry('07:00'), exit('17:30')], '18:00')),
    ).toBe('Tiempo extra estimado en diciembre: 2 h 30 min');
  });

  it('complete days without overtime still say so: 0 min', () => {
    expect(
      recordLine(jornada([entry('07:00'), exit('12:00')], '18:00')),
    ).toBe('Tiempo extra estimado en diciembre: 0 min');
  });
});

describe('today on the Jornada screen', () => {
  it.each([
    ['no marks', [], '12:00', { hours: null, extra: null }],
    [
      'running, below eight hours',
      [entry('07:00')],
      '12:10',
      { hours: 'Llevas 5 h 10 min desde tu entrada.', extra: null },
    ],
    [
      'running, past eight hours',
      [entry('07:00')],
      '16:12',
      {
        hours: 'Llevas 9 h 12 min desde tu entrada.',
        extra: 'Tiempo extra estimado: 1 h 12 min.',
      },
    ],
    [
      'closed',
      [entry('07:00'), exit('17:28')],
      '18:00',
      {
        hours: 'Tu jornada de hoy: 10 h 28 min.',
        extra: 'Tiempo extra estimado: 2 h 28 min.',
      },
    ],
  ])('%s', (_name, marks, now, lines) => {
    expect(todayLines(jornada(marks, now).today)).toEqual(lines);
  });
});

describe('MARCAR says what comes next', () => {
  it.each([
    ['nothing known yet', null, 'MARCAR'],
    ['no entry today', jornada([]).today, 'MARCAR ENTRADA'],
    ['an entry without exit', jornada([entry('07:00')]).today, 'MARCAR SALIDA'],
    [
      'the day closed',
      jornada([entry('07:00'), exit('17:00')], '18:00').today,
      'MARCAR',
    ],
    ['an exit alone', jornada([exit('17:00')], '18:00').today, 'MARCAR'],
  ])('%s', (_name, today, label) => {
    expect(markLabel(today)).toBe(label);
  });
});

describe('the date under the title', () => {
  it.each([
    ['2026-12-02', 'Miércoles 2 de diciembre'],
    ['2026-11-30', 'Lunes 30 de noviembre'],
    ['2026-12-06', 'Domingo 6 de diciembre'],
  ])('%s reads «%s»', (date, title) => {
    expect(dateTitle(date)).toBe(title);
  });
});
