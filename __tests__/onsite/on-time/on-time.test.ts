/**
 * @jest-environment node
 */
import { onTimeLine, onTimeShown } from '../../../src/onsite/on-time/on-time';

const DECEMBER = { month: '2026-12', onTime: 38, expected: 40 };

describe('«Reportes a tiempo» in words', () => {
  it('says the month’s count, by the month it is of', () => {
    expect(onTimeLine(DECEMBER)).toBe(
      'Reportes a tiempo en diciembre: 38 de 40.',
    );
    expect(onTimeLine({ month: '2027-01', onTime: 0, expected: 3 })).toBe(
      'Reportes a tiempo en enero: 0 de 3.',
    );
  });

  it('says nothing without a count, or with nothing expected yet: never a made-up number', () => {
    expect(onTimeLine(null)).toBeNull();
    expect(onTimeLine({ month: '2026-12', onTime: 0, expected: 0 })).toBeNull();
  });

  it('«Mi registro» shows the copy’s date only when it is the phone’s, not this session’s answer', () => {
    const copy = { count: DECEMBER, fetchedAt: '2026-12-02T15:20:00.000Z' };
    expect(onTimeShown(copy, true)).toEqual({
      line: 'Reportes a tiempo en diciembre: 38 de 40.',
      copy: null,
    });
    expect(onTimeShown(copy, false)).toEqual({
      line: 'Reportes a tiempo en diciembre: 38 de 40.',
      copy: 'Copia del 2 de diciembre, 10:20 a. m.',
    });
    expect(onTimeShown(null, false)).toBeNull();
    expect(
      onTimeShown(
        { ...copy, count: { ...DECEMBER, onTime: 0, expected: 0 } },
        true,
      ),
    ).toBeNull();
  });
});
