import { describe, expect, it } from 'vitest';
import {
  clockLabel,
  nearestBar,
  nightSpan,
  qualityBand,
  rollingMean,
  skyWindow,
  timeTicks,
  usualNight,
} from '../src/lib/sky.js';

const noon = (date: string) => Date.parse(`${date}T12:00:00Z`);

describe('night chart pointer selection', () => {
  const bars = [
    { id: 'early', x: 10, y: 10, height: 20 },
    { id: 'nap', x: 10, y: 40, height: 5 },
    { id: 'later', x: 50, y: 30, height: 20 },
    { id: 'last', x: 70, y: 20, height: 20 },
  ];

  it('handles empty charts, outside edges and gaps in wake dates', () => {
    expect(nearestBar([], 0, 0)).toBeNull();
    expect(nearestBar(bars, -10, 43)).toBe('nap');
    expect(nearestBar(bars, 100, 50)).toBe('last');
    expect(nearestBar(bars, 29, 48)).toBe('nap');
    expect(nearestBar(bars, 31, 10)).toBe('later');
  });

  it('checks both columns at a midpoint and prefers the last drawn bar on a complete tie', () => {
    expect(nearestBar(bars, 30, 11)).toBe('early');
    expect(nearestBar(bars, 30, 49)).toBe('later');
    expect(nearestBar(bars, 30, 42)).toBe('later');
    expect(nearestBar(bars, 10, 35)).toBe('nap');
    expect(nearestBar(bars, 10, 30)).toBe('early');
  });
});

describe('night chart geometry', () => {
  it('keeps a night that crosses midnight in one span', () => {
    expect(nightSpan({ bedtime: '2024-01-07 22:30:00', wakeTime: '2024-01-08 07:00:00' })).toEqual({
      start: 10.5,
      end: 19,
    });
    expect(nightSpan({ bedtime: '2024-01-08 00:30:00', wakeTime: '2024-01-08 13:00:00' })).toEqual({
      start: 12.5,
      end: 25,
    });
  });

  it('rejects unreadable or reversed timestamps', () => {
    expect(nightSpan({ bedtime: 'unknown', wakeTime: '2024-01-08 07:00:00' })).toBeNull();
    expect(
      nightSpan({ bedtime: '2024-01-08 07:00:00', wakeTime: '2024-01-07 07:00:00' }),
    ).toBeNull();
  });

  it('does not let a rare nap move the usual night or the visible window', () => {
    const spans = Array.from({ length: 99 }, () => ({ start: 11.5, end: 19.5 }));
    spans.push({ start: 3, end: 4 });
    expect(usualNight(spans)).toEqual({ start: 11.5, end: 19.5 });
    expect(skyWindow(spans)).toEqual({ start: 11, end: 20 });
    expect(usualNight([])).toBeNull();
    expect(skyWindow([])).toEqual({ start: 9, end: 21 });
  });

  it('labels clock positions around noon and midnight', () => {
    expect(clockLabel(0)).toBe('12:00 PM');
    expect(clockLabel(12)).toBe('12:00 AM');
    expect(clockLabel(11.9999)).toBe('12:00 AM');
    expect(clockLabel(19.5)).toBe('7:30 AM');
    expect(clockLabel(25, false)).toBe('1 PM');
    expect(clockLabel(-0.5)).toBe('11:30 AM');
    expect(clockLabel(-13)).toBe('11:00 PM');
  });

  it('splits quality at 60 and 80', () => {
    expect([59, 60, 79, 80].map(qualityBand)).toEqual(['low', 'mid', 'mid', 'high']);
  });

  it('aligns ticks with the calendar and respects the limit', () => {
    expect(timeTicks(noon('2024-01-01'), noon('2024-01-03'), 6).map((tick) => tick.label)).toEqual([
      'Mon, Jan 1',
      'Tue, Jan 2',
      'Wed, Jan 3',
    ]);
    expect(timeTicks(noon('2024-11-15'), noon('2025-02-20'), 4).map((tick) => tick.label)).toEqual([
      'Dec 2024',
      'Jan 2025',
      'Feb',
    ]);
    for (const last of ['2024-01-01', '2024-06-01', '2030-01-01', '2090-01-01'])
      expect(timeTicks(noon('2024-01-01'), noon(last), 5).length).toBeLessThanOrEqual(5);
  });

  it('averages over calendar days, not over rows', () => {
    const times = ['2024-01-01', '2024-01-02', '2024-03-01'].map(noon);
    expect(rollingMean(times, [2, 4, 9], 14)).toEqual([3, 3, 9]);
  });

  it('covers exactly the stated number of days', () => {
    const start = noon('2024-01-01');
    const times = Array.from({ length: 46 }, (_, index) => start + index * 86_400_000);
    // Distinct values at both ends of the window of January 15: the 8th is in, the 22nd is out.
    const values = times.map((_, index) => (index === 7 ? 14 : index === 21 ? 1400 : 0));
    const means = rollingMean(times, values, 14);
    expect(means[14]).toBeCloseTo(1);
    expect(means[15]).toBeCloseTo(100);
    expect(
      rollingMean(
        times,
        times.map(() => 5),
        14,
      ),
    ).toEqual(times.map(() => 5));
  });
});
