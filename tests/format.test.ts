import { describe, expect, it } from 'vitest';
import {
  clock,
  dateLabel,
  dateRange,
  dayLabel,
  daysBefore,
  duration,
  notesLabel,
  numberLabel,
  pressureLabel,
} from '../src/lib/format.js';

describe('wall-clock display helpers', () => {
  it('formats dates without the system time zone affecting their calendar day', () => {
    expect(dateLabel('2024-01-08')).toBe('Jan 8');
    expect(dateLabel('2024-01-08', true)).toBe('Monday, January 8, 2024');
    expect(dateLabel('not-a-date')).toBe('not-a-date');
  });
  it('names the weekday in compact dates', () => {
    expect(dayLabel('2024-01-08')).toBe('Mon, Jan 8, 2024');
    expect(dayLabel('2024-01-08', false)).toBe('Mon, Jan 8');
    expect(dayLabel('not-a-date')).toBe('not-a-date');
  });
  it('displays the year on both sides of a multi-year range', () => {
    expect(dateRange('2023-12-31', '2024-01-08')).toBe('Dec 31, 2023 – Jan 8, 2024');
    expect(dateRange('2024-01-01', '2024-01-08')).toBe('Jan 1 – Jan 8, 2024');
  });
  it('uses rounded total minutes without displaying 60 minutes', () => {
    expect(duration(28799)).toBe('8h 00m');
    expect(duration(0)).toBe('0h 00m');
    expect(duration(null)).toBe('Not recorded');
    expect(duration(undefined)).toBe('Not recorded');
    expect(duration(Number.NaN)).toBe('Not recorded');
  });
  it('does not confuse missing or nonfinite measurements with zero', () => {
    expect(numberLabel(0, '%')).toBe('0%');
    expect(numberLabel(1234.56, ' lux', 1)).toBe('1,234.6 lux');
    expect(numberLabel(null)).toBe('Not recorded');
    expect(numberLabel(Infinity)).toBe('Not recorded');
  });
  it('displays stored pascals as hectopascals, keeping missing pressure distinct', () => {
    expect(pressureLabel(101325)).toBe('1,013.3 hPa');
    expect(pressureLabel(0)).toBe('0 hPa');
    expect(pressureLabel(null)).toBe('Not recorded');
  });
  it('keeps source clock hours without time-zone conversion', () => {
    expect(clock('2024-01-08 00:05:00')).toBe('12:05 AM');
    expect(clock('2024-01-08T12:15:00')).toBe('12:15 PM');
    expect(clock('2024-01-08 23:45:00')).toBe('11:45 PM');
    expect(clock('missing')).toBe('missing');
  });
  it('separates note tags without touching times or links', () => {
    expect(notesLabel('Caffeine:Late meal')).toBe('Caffeine, Late meal');
    expect(notesLabel('Asleep at 10:30, see https://example.com')).toBe(
      'Asleep at 10:30, see https://example.com',
    );
    expect(notesLabel('Mood: calm')).toBe('Mood: calm');
  });
  it('anchors relative presets to the latest export date, including leap days', () => {
    expect(daysBefore('2024-03-01', 1)).toBe('2024-02-29');
    expect(daysBefore('2024-01-08', 29)).toBe('2023-12-10');
  });
});
