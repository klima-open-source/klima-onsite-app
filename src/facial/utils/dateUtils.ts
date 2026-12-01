export function formatDisplayDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export function formatDisplayTime(timeStr: string): string {
  // HH:mm from HH:mm:ss
  return timeStr.substring(0, 5);
}

const BOGOTA_UTC_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Converts an epoch timestamp to Colombia civil time (UTC-5) without consulting
 * the device time-zone setting. Colombia does not observe daylight saving time.
 */
export function getBogotaDateTime(wallMs: number): { fecha: string; hora: string } {
  const colombia = new Date(wallMs - BOGOTA_UTC_OFFSET_MS);
  const year = colombia.getUTCFullYear();
  const month = String(colombia.getUTCMonth() + 1).padStart(2, '0');
  const day = String(colombia.getUTCDate()).padStart(2, '0');
  const hours = String(colombia.getUTCHours()).padStart(2, '0');
  const minutes = String(colombia.getUTCMinutes()).padStart(2, '0');
  const seconds = String(colombia.getUTCSeconds()).padStart(2, '0');

  return {
    fecha: `${year}-${month}-${day}`,
    hora: `${hours}:${minutes}:${seconds}`,
  };
}

export function getBogotaDate(wallMs: number = Date.now()): string {
  return getBogotaDateTime(wallMs).fecha;
}

// Local YYYY-MM-DD (NOT UTC). toISOString() is UTC and rolls to the next day in
// negative-offset zones (e.g. Colombia UTC-5) for any time after ~19:00 local —
// which stored attendance records on the wrong calendar day.
function toLocalISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentDate(): string {
  return getBogotaDate();
}

export function getCurrentTime(): string {
  return getBogotaDateTime(Date.now()).hora;
}

export function getWeekStart(): string {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());
  return toLocalISODate(d);
}

export function getWeekEnd(): string {
  const d = new Date();
  d.setDate(d.getDate() + (6 - d.getDay()));
  return toLocalISODate(d);
}

// month is 1-based (1=Jan … 12=Dec)
export function getMonthStart(year: number, month: number): string {
  const m = String(month).padStart(2, '0');
  return `${year}-${m}-01`;
}

export function getMonthEnd(year: number, month: number): string {
  const day = new Date(year, month, 0).getDate();
  const m = String(month).padStart(2, '0');
  return `${year}-${m}-${String(day).padStart(2, '0')}`;
}

// month is 1-based
export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

// Returns 0=Sun, 1=Mon, ..., 6=Sat for a YYYY-MM-DD string
export function getDayOfWeek(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}
