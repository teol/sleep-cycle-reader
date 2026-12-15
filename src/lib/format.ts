import { numericMetrics } from './filters.js';

const dayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const fullFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Date-only values are calendar labels, never local instants. */
export function dateLabel(value: string, full = false): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : (full ? fullFormat : dayFormat).format(date);
}

const weekdayFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** Compact date with its weekday: "Mon, Jan 8, 2024", or without the year on a chart axis. */
export function dayLabel(value: string, year = true): string {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return `${weekdayFormat.format(date)}${year ? `, ${value.slice(0, 4)}` : ''}`;
}

export function dateRange(from: string, to: string): string {
  const firstYear = from.slice(0, 4);
  const lastYear = to.slice(0, 4);
  return `${dateLabel(from)}${firstYear !== lastYear ? `, ${firstYear}` : ''} – ${dateLabel(to)}, ${lastYear}`;
}

export function duration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return 'Not recorded';
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export function numberLabel(value: number | null | undefined, suffix = '', digits = 0): string {
  return value == null || !Number.isFinite(value)
    ? 'Not recorded'
    : `${value.toLocaleString('en-US', { maximumFractionDigits: digits })}${suffix}`;
}

/** Stored in Pa, displayed in hPa like the measurement filters. */
export function pressureLabel(pascals: number | null): string {
  return numberLabel(pascals === null ? null : pascals / numericMetrics.pressure.scale, ' hPa', 1);
}

export function clock(value: string): string {
  const match = value.match(/[T ](\d{2}):(\d{2})/);
  if (!match) return value;
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`;
}

export function daysBefore(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** Sleep Cycle joins note tags with bare colons. Times such as 10:30 in a note stay intact. */
export function notesLabel(notes: string): string {
  return notes.replace(/(?<!\s):(?=[^\s\d/])/g, ', ');
}
