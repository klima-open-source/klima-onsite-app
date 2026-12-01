import {
  getMonthStart,
  getMonthEnd,
  getDaysInMonth,
  getDayOfWeek,
  getBogotaDateTime,
} from '../../src/facial/utils/dateUtils';

test('getBogotaDateTime converts UTC to fixed Colombia time', () => {
  expect(getBogotaDateTime(Date.UTC(2026, 6, 29, 14, 30, 45))).toEqual({
    fecha: '2026-07-29',
    hora: '09:30:45',
  });
});

test('getBogotaDateTime handles the previous Colombia calendar day', () => {
  expect(getBogotaDateTime(Date.UTC(2026, 0, 1, 3, 15, 0))).toEqual({
    fecha: '2025-12-31',
    hora: '22:15:00',
  });
});

test('getMonthStart returns first day of month', () => {
  expect(getMonthStart(2026, 5)).toBe('2026-05-01'); // month is 1-based
});

test('getMonthEnd returns last day of month', () => {
  expect(getMonthEnd(2026, 5)).toBe('2026-05-31');
});

test('getDaysInMonth returns 31 for May 2026', () => {
  expect(getDaysInMonth(2026, 5)).toBe(31);
});

test('getDayOfWeek returns 0=Sun for 2026-05-03', () => {
  expect(getDayOfWeek('2026-05-03')).toBe(0); // Sunday
});
