import { dateLabel, dayLabel } from './format.js';

/**
 * Geometry of the night chart. Clock positions are hours after noon (0 = noon, 12 = midnight,
 * 24 = the next noon), so a night that crosses midnight stays one continuous span.
 */
export interface NightSpan {
  start: number;
  end: number;
}

interface NightBar {
  id: string;
  x: number;
  y: number;
  height: number;
}

/** Bars follow wake-date order. Several sessions can share the same horizontal center. */
export function nearestBar(bars: readonly NightBar[], x: number, y: number): string | null {
  // Find the first column at or to the right of the pointer.
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (bars[mid].x < x) low = mid + 1;
    else high = mid;
  }

  // Include all sessions in the closest column, or both columns at an exact midpoint.
  const distance = (i: number) => Math.abs(bars[i].x - x);
  const closest = Math.min(
    low > 0 ? distance(low - 1) : Infinity,
    low < bars.length ? distance(low) : Infinity,
  );
  while (low > 0 && distance(low - 1) === closest) low--;
  let best: string | null = null;
  let vertical = Infinity;
  for (let i = low; i < bars.length && distance(i) === closest; i++) {
    const bar = bars[i];
    const dy = Math.max(bar.y - y, y - bar.y - bar.height, 0);
    // On a complete tie the last drawn bar is on top.
    if (dy <= vertical) {
      best = bar.id;
      vertical = dy;
    }
  }
  return best;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Exported wall-clock timestamps carry no time zone: both ends are read on the same clock. */
function wallClock(value: string): number {
  return Date.parse(`${value.slice(0, 19).replace(' ', 'T')}Z`);
}

export function nightSpan(night: { bedtime: string; wakeTime: string }): NightSpan | null {
  const bed = wallClock(night.bedtime);
  const wake = wallClock(night.wakeTime);
  if (!Number.isFinite(bed) || !Number.isFinite(wake) || wake < bed) return null;
  const start = ((bed % DAY) / HOUR + 12) % 24;
  return { start, end: start + (wake - bed) / HOUR };
}

function quantile(sorted: number[], ratio: number): number {
  const position = (sorted.length - 1) * ratio;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

const ascending = (a: number, b: number) => a - b;

/** Median bedtime and wake time: a stray afternoon nap must not move them. */
export function usualNight(spans: NightSpan[]): NightSpan | null {
  if (!spans.length) return null;
  return {
    start: quantile(spans.map((span) => span.start).sort(ascending), 0.5),
    end: quantile(spans.map((span) => span.end).sort(ascending), 0.5),
  };
}

const nearest = (hour: number, center: number) => hour - 24 * Math.round((hour - center) / 24);

/**
 * Mean night on the clock, where 11:30 AM and 12:30 PM are one hour apart although the position of
 * a span restarts at noon. `around` picks the side of noon to draw it on: the one closest to that
 * hour, so several means share one axis.
 */
export function meanNight(
  nights: { bedtime: string; wakeTime: string }[],
  around: number | null = null,
): NightSpan | null {
  const spans = nights.map(nightSpan).filter((span) => span !== null);
  if (!spans.length) return null;
  const turn = (2 * Math.PI) / 24;
  const across = spans.reduce((sum, span) => sum + Math.cos(span.start * turn), 0);
  const along = spans.reduce((sum, span) => sum + Math.sin(span.start * turn), 0);
  // Bedtimes spread evenly around the clock point nowhere: they are averaged as a usual night.
  const center =
    Math.hypot(across, along) < spans.length * 1e-6 ? 12 : Math.atan2(along, across) / turn;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const start = nearest(mean(spans.map((span) => nearest(span.start, center))), around ?? 12);
  // Durations do not depend on the side of noon.
  return { start, end: start + mean(spans.map((span) => span.end - span.start)) };
}

/**
 * Whole hours shown by the chart. Rare sessions such as naps would squash every other night, so
 * the window follows the bulk of the data; callers clamp and report what extends beyond it.
 */
export function skyWindow(spans: NightSpan[]): NightSpan {
  if (!spans.length) return { start: 9, end: 21 };
  const start = Math.floor(quantile(spans.map((span) => span.start).sort(ascending), 0.02) - 0.25);
  const end = Math.ceil(quantile(spans.map((span) => span.end).sort(ascending), 0.98) + 0.25);
  return { start: Math.max(0, start), end: Math.max(end, start + 8) };
}

export function clockLabel(hoursAfterNoon: number, withMinutes = true): string {
  const minutes = (((Math.round(hoursAfterNoon * 60) + 12 * 60) % 1440) + 1440) % 1440;
  const hour = Math.floor(minutes / 60);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const minute = withMinutes ? `:${String(minutes % 60).padStart(2, '0')}` : '';
  return `${hour % 12 || 12}${minute} ${suffix}`;
}

export type QualityBand = 'low' | 'mid' | 'high';
export function qualityBand(quality: number): QualityBand {
  return quality >= 80 ? 'high' : quality >= 60 ? 'mid' : 'low';
}

export interface TimeTick {
  time: number;
  label: string;
}

const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

/** Calendar-aligned ticks between two noon-UTC dates, never more than `max`. */
export function timeTicks(first: number, last: number, max: number): TimeTick[] {
  const days = Math.round((last - first) / DAY);
  for (const step of [1, 2, 7, 14])
    if (Math.floor(days / step) + 1 <= max)
      return Array.from({ length: Math.floor(days / step) + 1 }, (_, index) => {
        const time = first + index * step * DAY;
        const date = new Date(time).toISOString();
        // Weekly steps always land on the same weekday: naming it would only add noise.
        return { time, label: step < 7 ? dayLabel(date, false) : dateLabel(date) };
      });
  const from = new Date(first);
  for (const step of [1, 2, 3, 6, 12, 24, 60, 120]) {
    const ticks: TimeTick[] = [];
    let month = Math.ceil((from.getUTCFullYear() * 12 + from.getUTCMonth()) / step) * step;
    for (; ; month += step) {
      const time = Date.UTC(Math.floor(month / 12), month % 12, 1, 12);
      if (time > last) break;
      if (time < first) continue;
      const name = monthFormat.format(time);
      const year = Math.floor(month / 12);
      ticks.push({ time, label: !ticks.length || month % 12 === 0 ? `${name} ${year}` : name });
    }
    if (ticks.length <= max) return ticks;
  }
  return [];
}

/**
 * Centered on calendar days rather than rows, so gaps in the export do not stretch the window.
 * Half open: both ends would make an even number of days one day too long.
 */
export function rollingMean(times: number[], values: number[], days: number): number[] {
  const reach = (days * DAY) / 2;
  let low = 0;
  let high = 0;
  let sum = 0;
  return times.map((time) => {
    while (high < times.length && times[high] < time + reach) sum += values[high++];
    while (times[low] < time - reach) sum -= values[low++];
    return sum / (high - low);
  });
}
