import type { TrendPoint } from './contracts.js';
import { duration, numberLabel } from './format.js';
import { clockLabel, nightSpan } from './sky.js';

/** Bars measure an amount from zero, dots a position in time, spans a whole night on the clock. */
export type MetricShape = 'bar' | 'line' | 'span';
export type MetricScale = 'percent' | 'duration' | 'clock' | 'number';

export interface Metric {
  id: string;
  title: string;
  shape: MetricShape;
  scale: MetricScale;
  /** Null when the night has no such measurement, which is never the same as zero. */
  value: (night: TrendPoint) => number | null;
  format: (value: number | null) => string;
  /** Names of the two extremes in the enlarged chart. */
  extremes: [low: string, high: string];
}
export interface MetricGroup {
  title: string;
  metrics: Metric[];
}

const percent = (value: number | null) => numberLabel(value, '%');
const clock = (value: number | null) => (value === null ? 'Not recorded' : clockLabel(value));
const amount =
  (suffix = '', digits = 0) =>
  (value: number | null) =>
    numberLabel(value, suffix, digits);
const least: Metric['extremes'] = ['Lowest', 'Highest'];
const shortest: Metric['extremes'] = ['Shortest', 'Longest'];
const earliest: Metric['extremes'] = ['Earliest', 'Latest'];

/** The measurements of the Sleep Cycle statistics tab, grouped like the night details. */
export const metricGroups: MetricGroup[] = [
  {
    title: 'Rhythm',
    metrics: [
      {
        id: 'regularity',
        title: 'Regularity',
        shape: 'span',
        scale: 'clock',
        value: (night) => night.regularity,
        format: percent,
        extremes: least,
      },
      {
        id: 'bedtime',
        title: 'Bedtime',
        shape: 'line',
        scale: 'clock',
        value: (night) => nightSpan(night)?.start ?? null,
        format: clock,
        extremes: earliest,
      },
      {
        id: 'wake',
        title: 'Wake time',
        shape: 'line',
        scale: 'clock',
        value: (night) => nightSpan(night)?.end ?? null,
        format: clock,
        extremes: earliest,
      },
    ],
  },
  {
    title: 'Sleep',
    metrics: [
      {
        id: 'quality',
        title: 'Sleep quality',
        shape: 'bar',
        scale: 'percent',
        value: (night) => night.quality,
        format: percent,
        extremes: least,
      },
      {
        id: 'inBed',
        title: 'Time in bed',
        shape: 'bar',
        scale: 'duration',
        value: (night) => night.inBed,
        format: duration,
        extremes: shortest,
      },
      {
        id: 'asleep',
        title: 'Time asleep',
        shape: 'bar',
        scale: 'duration',
        value: (night) => night.asleep,
        format: duration,
        extremes: shortest,
      },
      {
        id: 'onset',
        title: 'Time to fall asleep',
        shape: 'line',
        scale: 'duration',
        value: (night) => night.onset,
        format: duration,
        extremes: shortest,
      },
    ],
  },
  {
    title: 'Breathing and sound',
    metrics: [
      {
        id: 'snoring',
        title: 'Snoring time',
        shape: 'bar',
        scale: 'duration',
        value: (night) => night.snoring,
        format: duration,
        extremes: shortest,
      },
      {
        id: 'breathing',
        title: 'Breathing disruptions',
        shape: 'bar',
        scale: 'number',
        value: (night) => night.breathing,
        format: amount(' / hour', 1),
        extremes: least,
      },
      {
        id: 'coughing',
        title: 'Coughing',
        shape: 'bar',
        scale: 'number',
        value: (night) => night.coughing,
        format: amount(' / hour', 2),
        extremes: least,
      },
      {
        id: 'noise',
        title: 'Ambient noise',
        shape: 'bar',
        scale: 'number',
        value: (night) => night.noise,
        format: amount(' dB', 1),
        extremes: least,
      },
    ],
  },
  {
    title: 'Day and surroundings',
    metrics: [
      {
        id: 'steps',
        title: 'Steps',
        shape: 'bar',
        scale: 'number',
        value: (night) => night.steps,
        format: amount(),
        extremes: least,
      },
      {
        id: 'light',
        title: 'Ambient light',
        shape: 'bar',
        scale: 'number',
        value: (night) => night.light,
        format: amount(' lux', 2),
        extremes: least,
      },
    ],
  },
];

/** Mean of the recorded values only. */
export function average(nights: TrendPoint[], value: Metric['value']): number | null {
  let sum = 0;
  let count = 0;
  for (const night of nights) {
    const recorded = value(night);
    if (recorded === null) continue;
    sum += recorded;
    count += 1;
  }
  return count ? sum / count : null;
}

export interface Axis {
  low: number;
  high: number;
  ticks: number[];
}

const MINUTE = 60;
const steps: Record<Exclude<MetricScale, 'percent' | 'number'>, number[]> = {
  duration: [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720].map((step) => step * MINUTE),
  clock: [0.5, 1, 2, 3, 4, 6, 12],
};

function* stepsOf(scale: MetricScale): Generator<number> {
  if (scale === 'duration' || scale === 'clock') {
    yield* steps[scale];
    for (let step = steps[scale].at(-1)! * 2; ; step *= 2) yield step;
  }
  for (let size = 0.1; ; size *= 10) for (const step of [1, 2, 5]) yield step * size;
}

/** Round bounds around the values. Everything but a clock position starts at zero. */
export function axisFor(values: number[], scale: MetricScale, intervals = 3): Axis {
  const build = (low: number, high: number, step: number): Axis => ({
    low,
    high,
    ticks: Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) =>
      Number((low + index * step).toFixed(6)),
    ),
  });
  if (scale === 'percent') return build(0, 100, intervals > 3 ? 20 : 50);
  // Tiny amounts, such as one cough in a whole night, must not fill the chart.
  const floor = scale === 'duration' ? 10 * MINUTE : 1;
  const high = values.length ? Math.max(...values) : 0;
  const top = scale === 'clock' ? high : Math.max(high, floor);
  const bottom = scale === 'clock' && values.length ? Math.min(...values) : 0;
  for (const step of stepsOf(scale)) {
    const from = Math.floor(bottom / step);
    const to = Math.max(Math.ceil(Number((top / step).toFixed(6))), from + 1);
    if (to - from <= intervals) return build(from * step, to * step, step);
  }
  throw new Error('Unreachable: steps grow without limit.');
}

export function axisLabel(value: number, scale: MetricScale): string {
  if (scale === 'percent') return `${value}%`;
  if (scale === 'clock') return clockLabel(value, value % 1 !== 0);
  if (scale === 'number') return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (value === 0) return '0';
  const minutes = Math.round(value / MINUTE);
  const hours = Math.floor(minutes / 60);
  return [hours ? `${hours}h` : '', minutes % 60 ? `${minutes % 60}m` : '']
    .filter(Boolean)
    .join(' ');
}
