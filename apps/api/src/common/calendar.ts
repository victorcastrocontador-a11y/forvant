/**
 * Calendário de expediente: horário comercial, feriados e cálculo de tempo útil (SLA).
 * Todas as funções recebem/retornam instantes UTC (Date) e usam o fuso da organização.
 */
export interface BusinessInterval {
  weekday: number; // 0 = domingo
  start: string; // "08:00"
  end: string; // "18:00"
}
export interface HolidayRange {
  dateStart: string; // YYYY-MM-DD (inclusive)
  dateEnd: string; // YYYY-MM-DD (inclusive)
}
export interface Calendar {
  tz: string;
  intervals: BusinessInterval[];
  holidays: HolidayRange[];
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(date: Date, tz: string) {
  const parts = Object.fromEntries(fmt(tz).formatToParts(date).map((p) => [p.type, p.value]));
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  const hh = Number(parts.hour);
  const mm = Number(parts.minute);
  return {
    y,
    m,
    d,
    weekday: WEEKDAYS[parts.weekday as string],
    minutes: hh * 60 + mm,
    seconds: Number(parts.second),
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Deslocamento (minutos) do fuso em relação ao UTC no instante dado. */
export function tzOffsetMinutes(date: Date, tz: string) {
  const p = localParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, Math.floor(p.minutes / 60), p.minutes % 60, p.seconds);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Converte data/hora local do fuso em instante UTC. */
export function localToUtc(y: number, m: number, d: number, minutes: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let ts = guess - tzOffsetMinutes(new Date(guess), tz) * 60000;
  ts = guess - tzOffsetMinutes(new Date(ts), tz) * 60000;
  return new Date(ts);
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

export function isHoliday(dateStr: string, holidays: HolidayRange[]) {
  return holidays.some((h) => dateStr >= h.dateStart && dateStr <= h.dateEnd);
}

export function holidayOn(date: Date, cal: Calendar) {
  return isHoliday(localParts(date, cal.tz).dateStr, cal.holidays);
}

export function isWithinBusinessHours(date: Date, cal: Calendar): boolean {
  if (!cal.intervals.length) return true;
  const p = localParts(date, cal.tz);
  if (isHoliday(p.dateStr, cal.holidays)) return false;
  return cal.intervals.some((i) => i.weekday === p.weekday && p.minutes >= toMin(i.start) && p.minutes < toMin(i.end));
}

/** Intervalos úteis (UTC) de um dia local, ordenados. */
function dayWindows(y: number, m: number, d: number, cal: Calendar): [number, number][] {
  const noon = localToUtc(y, m, d, 12 * 60, cal.tz);
  const p = localParts(noon, cal.tz);
  if (isHoliday(p.dateStr, cal.holidays)) return [];
  return cal.intervals
    .filter((i) => i.weekday === p.weekday)
    .map((i) => [localToUtc(y, m, d, toMin(i.start), cal.tz).getTime(), localToUtc(y, m, d, toMin(i.end), cal.tz).getTime()] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
}

function* days(from: Date, cal: Calendar, max = 800) {
  const p = localParts(from, cal.tz);
  const base = Date.UTC(p.y, p.m - 1, p.d);
  for (let i = 0; i < max; i++) {
    const dt = new Date(base + i * 86400_000);
    yield [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()] as const;
  }
}

/** Soma minutos úteis a partir de start. Sem expediente configurado, soma tempo corrido. */
export function addBusinessMinutes(start: Date, minutes: number, cal: Calendar): Date {
  if (!cal.intervals.length || minutes <= 0) return new Date(start.getTime() + Math.max(0, minutes) * 60000);
  let remaining = minutes * 60000;
  const cursor = start.getTime();
  for (const [y, m, d] of days(start, cal)) {
    for (const [a, b] of dayWindows(y, m, d, cal)) {
      const s = Math.max(a, cursor);
      if (s >= b) continue;
      const avail = b - s;
      if (remaining <= avail) return new Date(s + remaining);
      remaining -= avail;
    }
  }
  return new Date(start.getTime() + minutes * 60000);
}

/** Minutos úteis entre dois instantes. */
export function businessMinutesBetween(a: Date, b: Date, cal: Calendar): number {
  if (b <= a) return 0;
  if (!cal.intervals.length) return (b.getTime() - a.getTime()) / 60000;
  let total = 0;
  for (const [y, m, d] of days(a, cal)) {
    const ws = dayWindows(y, m, d, cal);
    for (const [s, e] of ws) {
      const from = Math.max(s, a.getTime());
      const to = Math.min(e, b.getTime());
      if (to > from) total += to - from;
    }
    if (localToUtc(y, m, d, 0, cal.tz).getTime() > b.getTime()) break;
  }
  return total / 60000;
}

/** Próximo instante em que o expediente começa (ou o próprio instante, se já estiver dentro). */
export function nextBusinessStart(from: Date, cal: Calendar): Date {
  if (isWithinBusinessHours(from, cal)) return from;
  for (const [y, m, d] of days(from, cal, 400)) {
    for (const [a] of dayWindows(y, m, d, cal)) if (a >= from.getTime()) return new Date(a);
  }
  return from;
}

export const DEFAULT_INTERVALS: BusinessInterval[] = [1, 2, 3, 4, 5].flatMap((weekday) => [
  { weekday, start: '08:00', end: '12:00' },
  { weekday, start: '13:00', end: '18:00' },
]);

export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
