import { describe, expect, it } from 'vitest';
import type { TrendPoint } from '../src/lib/contracts.js';
import { axisFor, axisLabel, metricGroups } from '../src/lib/metrics.js';
import {
  mainSleeps,
  periodIndex,
  periodLabel,
  periodStart,
  periodTick,
  periodWindow,
} from '../src/lib/periods.js';

const night = (date: string, values: Partial<TrendPoint> = {}): TrendPoint => ({
  id: `${date}-${values.bedtime ?? ''}`,
  date,
  bedtime: `${date} 01:00:00`,
  wakeTime: `${date} 08:00:00`,
  quality: 70,
  asleep: 24000,
  inBed: 25200,
  onset: 600,
  regularity: 80,
  snoring: 0,
  coughing: null,
  breathing: null,
  noise: null,
  light: null,
  steps: null,
  ...values,
});
const metrics = Object.fromEntries(
  metricGroups.flatMap((group) => group.metrics).map((metric) => [metric.id, metric]),
);

describe('measurements', () => {
  it('averages a week like the Sleep Cycle statistics tab', () => {
    // Read from the official charts, which show 02:26 and 09:03 for these seven nights.
    const week = [
      ['2026-12-09', '03:05', '08:47'],
      ['2026-12-10', '02:15', '08:48'],
      ['2026-12-11', '03:26', '11:00'],
      ['2026-12-12', '03:53', '09:07'],
      ['2026-12-13', '02:23', '09:02'],
      ['2026-12-14', '00:28', '07:25'],
      ['2026-12-15', '01:32', '09:11'],
    ].map(([date, bed, wake]) =>
      night(date, { bedtime: `${date} ${bed}:00`, wakeTime: `${date} ${wake}:00` }),
    );
    expect(metrics.bedtime.format(metrics.bedtime.average(week))).toBe('2:26 AM');
    expect(metrics.wake.format(metrics.wake.average(week))).toBe('9:03 AM');
  });

  it('averages bedtimes across midnight', () => {
    const nights = [
      night('2024-01-02', { bedtime: '2024-01-01 23:00:00' }),
      night('2024-01-03', { bedtime: '2024-01-03 01:00:00' }),
    ];
    expect(metrics.bedtime.format(metrics.bedtime.average(nights))).toBe('12:00 AM');
  });

  it('averages bedtimes on either side of noon', () => {
    const before = night('2024-01-01', {
      bedtime: '2024-01-01 11:30:00',
      wakeTime: '2024-01-01 19:30:00',
    });
    const after = night('2024-01-02', {
      bedtime: '2024-01-02 12:30:00',
      wakeTime: '2024-01-02 19:30:00',
    });
    const week = [before, after];
    expect(metrics.bedtime.format(metrics.bedtime.average(week))).toBe('12:00 PM');
    expect(metrics.wake.format(metrics.wake.average(week))).toBe('7:30 PM');
    // Drawn around their mean, both days stay one hour apart instead of twenty-three.
    const center = metrics.bedtime.average(week);
    const [first, second] = week.map((item) => metrics.bedtime.average([item], center)!);
    expect(second - first).toBeCloseTo(1);
    expect([first, second].map(metrics.bedtime.format)).toEqual(['11:30 AM', '12:30 PM']);
    expect(metrics.wake.format(metrics.wake.average([after], center))).toBe('7:30 PM');
  });

  it('gives bedtimes spread evenly around the clock a finite mean', () => {
    const nights = [
      night('2024-01-01', { bedtime: '2024-01-01 00:00:00' }),
      night('2024-01-02', { bedtime: '2024-01-01 12:00:00' }),
    ];
    expect(Number.isFinite(metrics.bedtime.average(nights))).toBe(true);
    expect(metrics.bedtime.average([])).toBeNull();
  });

  it('never counts a missing value as zero', () => {
    const nights = [night('2024-01-01', { steps: 4000 }), night('2024-01-02')];
    expect(metrics.steps.average(nights)).toBe(4000);
    expect(metrics.light.average(nights)).toBeNull();
    expect(metrics.light.format(null)).toBe('Not recorded');
    expect(metrics.coughing.average([night('2024-01-01', { coughing: 0 })])).toBe(0);
  });

  it('builds round axes that contain every value', () => {
    expect(axisFor([50, 90], 'percent').ticks).toEqual([0, 50, 100]);
    expect(axisFor([1040, 5450], 'number').ticks).toEqual([0, 2000, 4000, 6000]);
    expect(axisFor([5.2 * 3600, 7.6 * 3600], 'duration').high).toBe(9 * 3600);
    expect(axisFor([12.5, 15.9], 'clock')).toEqual({ low: 12, high: 16, ticks: [12, 14, 16] });
    // A few coughs a night stay small, and an empty chart still has a height.
    expect(axisFor([0.15], 'number').ticks).toEqual([0, 0.5, 1]);
    expect(axisFor([], 'number').high).toBe(1);
    expect(axisFor([], 'clock').high).toBeGreaterThan(axisFor([], 'clock').low);
    expect(axisFor([14, 14], 'clock').high).toBeGreaterThan(14);
    expect(axisFor([7 * 86400], 'duration').high).toBeGreaterThanOrEqual(7 * 86400);
  });

  it('labels axes briefly', () => {
    expect(axisLabel(0, 'duration')).toBe('0');
    expect(axisLabel(1200, 'duration')).toBe('20m');
    expect(axisLabel(5400, 'duration')).toBe('1h 30m');
    expect(axisLabel(14, 'clock')).toBe('2 AM');
    expect(axisLabel(14.5, 'clock')).toBe('2:30 AM');
    expect(axisLabel(50, 'percent')).toBe('50%');
    expect(axisLabel(6000, 'number')).toBe('6,000');
  });
});

describe('chart periods', () => {
  it('round-trips calendar periods, with weeks starting on Monday', () => {
    expect(periodStart(periodIndex('2024-02-29', 'day'), 'day')).toBe('2024-02-29');
    expect(periodStart(periodIndex('2026-12-13', 'week'), 'week')).toBe('2026-12-07');
    expect(periodStart(periodIndex('2026-12-14', 'week'), 'week')).toBe('2026-12-14');
    expect(periodStart(periodIndex('2026-12-15', 'month'), 'month')).toBe('2026-12-01');
    expect(periodStart(periodIndex('2026-12-15', 'year'), 'year')).toBe('2026-01-01');
  });

  it('keeps the longest sleep of a day', () => {
    const nap = night('2024-01-02', { bedtime: '2024-01-02 14:00:00', asleep: 1200 });
    const main = night('2024-01-02');
    expect(mainSleeps([night('2024-01-03'), nap, main]).map((item) => item.id)).toEqual([
      main.id,
      night('2024-01-03').id,
    ]);
  });

  it('shows full windows and skips stretches without nights', () => {
    const nights = ['2023-03-01', '2024-01-01', '2024-01-20', '2024-01-31'].map((date) =>
      night(date),
    );
    const latest = periodWindow(nights, 'days', null)!;
    expect(latest.periods).toHaveLength(14);
    expect(latest.periods.at(-1)!.end).toBe('2024-01-31');
    expect(latest.nights).toHaveLength(2);
    expect(latest.next).toBeNull();
    const earlier = periodWindow(nights, 'days', latest.previous)!;
    expect(earlier.periods.at(-1)!.end).toBe('2024-01-01');
    const oldest = periodWindow(nights, 'days', earlier.previous)!;
    expect(oldest.periods[0].start).toBe('2023-03-01');
    expect(oldest.previous).toBeNull();
    // Going forward again starts with the next recorded night.
    expect(periodWindow(nights, 'days', oldest.next)!.periods[0].start).toBe('2024-01-01');
  });

  it('never leaves the recorded dates when filters make the anchor obsolete', () => {
    const nights = ['2024-01-01', '2024-03-31'].map((date) => night(date));
    expect(periodWindow(nights, 'days', '2030-01-01')!.periods.at(-1)!.end).toBe('2024-03-31');
    expect(periodWindow(nights, 'days', '2020-01-01')!.periods[0].start).toBe('2024-01-01');
    expect(periodWindow([], 'days', null)).toBeNull();
    expect(periodWindow([night('2024-01-01')], 'days', null)!.periods).toHaveLength(14);
  });

  it('fits a whole history with the finest readable unit', () => {
    const unit = (last: string) =>
      periodWindow([night('2024-01-01'), night(last)], 'all', null)!.unit;
    expect(unit('2024-01-31')).toBe('day');
    expect(unit('2024-04-01')).toBe('week');
    expect(unit('2026-01-01')).toBe('month');
    expect(unit('2030-01-01')).toBe('year');
  });

  it('names periods', () => {
    const nights = [night('2026-12-15')];
    const last = (grouping: 'days' | 'weeks' | 'months') =>
      periodWindow(nights, grouping, null)!.periods.at(-1)!;
    expect(periodLabel(last('days'))).toBe('Tue, Dec 15, 2026');
    expect(periodLabel(last('weeks'))).toBe('Dec 14 – Dec 20, 2026');
    expect(periodLabel(last('months'))).toBe('December 2026');
    expect(periodTick(last('days'), false)).toBe('Dec 15');
    expect(periodTick(last('months'), false)).toBe('Dec');
    expect(periodTick(last('months'), true)).toBe('Dec ’26');
  });
});
