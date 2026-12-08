import { DateTime } from 'luxon';

export const ZONE = 'Europe/Belgrade';
export const LOCALE = 'sr-Latn-RS';
export const GROUP_INQUIRY_DAYS = 365;
export const weekdays = ['Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota', 'Nedelja'];
export type Interval = { start: number; end: number };
export type Period = { start: string; end: string };
export const localDate = (iso: string) => DateTime.fromISO(iso, { zone: ZONE, locale: LOCALE });
export const today = (now = Date.now()) => DateTime.fromMillis(now, { zone: ZONE }).toISODate()!;
export const shift = (date: string, days: number) => localDate(date).plus({ days }).toISODate()!;
export const iso = (ms: number) => new Date(ms).toISOString();

export function dateLabel(date: string, options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) {
  return localDate(date).toLocaleString(options);
}
export function clock(value: string) {
  return localDate(value).toFormat('HH:mm');
}
export function money(price: number) {
  return new Intl.NumberFormat(LOCALE, { useGrouping: 'always' }).format(price) + ' RSD';
}
export function minutesLabel(minute: number) {
  return String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
}
export function wallTime(date: string, minute: number): number[] {
  const day = localDate(date).plus({ days: Math.floor(minute / 1440) });
  const hour = Math.floor(minute % 1440 / 60);
  const within = minute % 60;
  const time = day.set({ hour, minute: within });
  if (time.hour !== hour || time.minute !== within) return [];
  return time.getPossibleOffsets().map(value => value.toMillis()).sort((a, b) => a - b);
}
export const weekday = (date: string) => localDate(date).weekday;
export const overlaps = (start: number, end: number, otherStart: number, otherEnd: number) =>
  start < otherEnd && end > otherStart;

export function dayPeriod(date: string): Period {
  return { start: iso(localDate(date).startOf('day').toMillis()), end: iso(localDate(shift(date, 1)).startOf('day').toMillis()) };
}

export function normalizeIntervals(intervals: Interval[]): Interval[] {
  const merged: Interval[] = [];
  for (const item of [...intervals].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (item.end <= item.start || (last && item.start < last.end)) {
      throw new Error('Proverite da kraj sledi početak i da se intervali ne preklapaju. Za kraj dana unesite 24:00.');
    }
    if (last?.end === item.start) last.end = item.end;
    else merged.push({ ...item });
  }
  return merged;
}

function openSpans(date: string, intervals: Interval[]) {
  const bounds = dayPeriod(date);
  const dayStart = Date.parse(bounds.start);
  const dayEnd = Date.parse(bounds.end);
  const minute = 60_000;
  if (dayEnd - dayStart === 1440 * minute) {
    return intervals.map(({ start, end }) => ({ start: dayStart + start * minute, end: dayStart + end * minute }));
  }
  const spans: Interval[] = [];
  for (let instant = dayStart; instant < dayEnd; instant += minute) {
    const local = DateTime.fromMillis(instant, { zone: ZONE });
    const wall = local.hour * 60 + local.minute;
    if (intervals.some(item => wall >= item.start && wall < item.end)) {
      const last = spans.at(-1);
      if (last?.end === instant) last.end += minute;
      else spans.push({ start: instant, end: instant + minute });
    }
  }
  return spans;
}

export function isWithinHours(date: string, intervals: Interval[], period: Period) {
  const start = Date.parse(period.start);
  const end = Date.parse(period.end);
  return openSpans(date, intervals).some(span => start >= span.start && end <= span.end);
}

export function slotsFor(date: string, intervals: Interval[], occupied: Period[], duration: number, now: number, admin = false) {
  const firstDate = today(now);
  if (date < firstDate || date > shift(firstDate, 90) || !intervals.length || duration < 1) return [];
  const earliest = admin ? now + 1 : now + 120 * 60_000;
  const blocked = occupied.map(value => ({ start: Date.parse(value.start), end: Date.parse(value.end) }));
  const candidates: Period[] = [];
  for (const span of openSpans(date, intervals)) {
    for (let start = span.start; start + duration * 60_000 <= span.end; start += 60_000) {
      if (start < earliest) continue;
      const minute = DateTime.fromMillis(start, { zone: ZONE }).minute;
      if (minute !== 0 && minute !== 30) continue;
      const end = start + duration * 60_000;
      if (!blocked.some(item => overlaps(start, end, item.start, item.end))) {
        candidates.push({ start: iso(start), end: iso(end) });
      }
    }
  }
  return candidates;
}

export function slotLabel(slot: Period, slots: Period[]) {
  const label = clock(slot.start);
  return slots.some(other => other.start !== slot.start && clock(other.start) === label)
    ? label + ' UTC' + localDate(slot.start).toFormat('ZZ') : label;
}
