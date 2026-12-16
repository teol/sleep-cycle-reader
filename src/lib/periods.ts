import type { TrendPoint } from './contracts.js';
import { dateLabel, dateRange, dayLabel } from './format.js';

/**
 * Calendar periods of the measurement charts. Dates are wall-clock labels, so a period is a whole
 * number of days, ISO weeks, months or years since the epoch and never a local instant.
 */
export type Unit = 'day' | 'week' | 'month' | 'year';
export type Grouping = 'days' | 'weeks' | 'months' | 'all';

export interface Period {
  index: number;
  unit: Unit;
  /** First and last calendar dates, both included. */
  start: string;
  end: string;
  nights: TrendPoint[];
}

const DAY = 86_400_000;
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

export function periodIndex(date: string, unit: Unit): number {
  const year = Number(date.slice(0, 4));
  if (unit === 'year') return year;
  if (unit === 'month') return year * 12 + Number(date.slice(5, 7)) - 1;
  const day = Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
  // January 1, 1970 was a Thursday: three days earlier, week 0 starts on a Monday.
  return unit === 'week' ? Math.floor((day + 3) / 7) : day;
}

export function periodStart(index: number, unit: Unit): string {
  if (unit === 'year') return isoDate(Date.UTC(index, 0, 1));
  if (unit === 'month') return isoDate(Date.UTC(Math.floor(index / 12), index % 12, 1));
  return isoDate((unit === 'week' ? index * 7 - 3 : index) * DAY);
}

const periodEnd = (index: number, unit: Unit) =>
  isoDate(Date.parse(periodStart(index + 1, unit)) - DAY);

/**
 * One sleep per wake date, the longest. Averaging a nap with the night before it would invent a
 * short night that never happened and move the bedtime to the afternoon.
 */
export function mainSleeps(points: TrendPoint[]): TrendPoint[] {
  const byDate = new Map<string, TrendPoint>();
  for (const point of points) {
    const other = byDate.get(point.date);
    if (!other || point.asleep > other.asleep) byDate.set(point.date, point);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

const windows = {
  days: { unit: 'day', size: 14 },
  weeks: { unit: 'week', size: 12 },
  months: { unit: 'month', size: 12 },
} as const;

/** The finest unit that still leaves every bar readable. */
function unitFor(first: string, last: string): Unit {
  const limits = [
    ['day', 31],
    ['week', 40],
    ['month', 48],
  ] as const;
  return (
    limits.find(([unit, max]) => periodIndex(last, unit) - periodIndex(first, unit) < max)?.[0] ??
    'year'
  );
}

export interface PeriodWindow {
  unit: Unit;
  periods: Period[];
  nights: TrendPoint[];
  /** Anchors of the neighboring windows, skipping stretches without any night. */
  previous: string | null;
  next: string | null;
}

/**
 * The periods on screen. `nights` are main sleeps in date order; `anchor` is a date in the last
 * period shown, or null to follow the latest night.
 */
export function periodWindow(
  nights: TrendPoint[],
  grouping: Grouping,
  anchor: string | null,
): PeriodWindow | null {
  const first = nights[0]?.date;
  const last = nights.at(-1)?.date;
  if (!first || !last) return null;
  const unit = grouping === 'all' ? unitFor(first, last) : windows[grouping].unit;
  const lowest = periodIndex(first, unit);
  const highest = periodIndex(last, unit);
  const size = grouping === 'all' ? highest - lowest + 1 : windows[grouping].size;
  // Short histories keep a full window, so a single night does not become one giant column.
  const end = Math.min(
    highest,
    Math.max(anchor ? periodIndex(anchor, unit) : highest, Math.min(highest, lowest + size - 1)),
  );
  const start = end - size + 1;
  const periods: Period[] = Array.from({ length: size }, (_, offset) => ({
    index: start + offset,
    unit,
    start: periodStart(start + offset, unit),
    end: periodEnd(start + offset, unit),
    nights: [],
  }));
  let before: string | null = null;
  let after: string | null = null;
  for (const night of nights) {
    const index = periodIndex(night.date, unit);
    if (index < start) before = night.date;
    else if (index > end) after ??= night.date;
    else periods[index - start].nights.push(night);
  }
  return {
    unit,
    periods,
    nights: periods.flatMap((period) => period.nights),
    previous: before,
    next: after && periodEnd(periodIndex(after, unit) + size - 1, unit),
  };
}

const monthName = (date: string, month: 'short' | 'long') =>
  new Intl.DateTimeFormat('en-US', { month, timeZone: 'UTC' }).format(Date.parse(date));

export function periodLabel(period: Period): string {
  if (period.unit === 'day') return dayLabel(period.start);
  if (period.unit === 'week') return dateRange(period.start, period.end);
  const year = period.start.slice(0, 4);
  return period.unit === 'year' ? year : `${monthName(period.start, 'long')} ${year}`;
}

/** Short label under a column; `years` tells months of several years apart. */
export function periodTick(period: Period, years: boolean): string {
  if (period.unit === 'year') return period.start.slice(0, 4);
  if (period.unit !== 'month') return dateLabel(period.start);
  const name = monthName(period.start, 'short');
  return years ? `${name} ’${period.start.slice(2, 4)}` : name;
}
