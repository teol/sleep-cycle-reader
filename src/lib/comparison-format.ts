import {
  numericMetrics,
  sleepFiltersSchema,
  type ComparisonGroup,
  type ComparisonMetric,
  type EffectDirection,
  type GroupKey,
  type MetricEffect,
  type NoteEffectMetric,
  type SleepFilters,
} from './filters.js';

export interface ComparisonSettings {
  groupBy: GroupKey;
  metric: ComparisonMetric;
  minNights: number;
  a: SleepFilters;
  b: SleepFilters;
}

const scopeKeys = ['from', 'to', 'minQuality', 'search', 'conditions'];

/** Keep only the dashboard scope: journal paging and sorting must not trigger a new comparison. */
export function comparisonParams(query: string, settings: ComparisonSettings): string {
  const params = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(query))
    if (scopeKeys.includes(key)) params.set(key, value);
  params.set('groupBy', settings.groupBy);
  params.set('metric', settings.metric);
  params.set('minNights', String(settings.minNights));
  params.set('a', JSON.stringify(settings.a));
  params.set('b', JSON.stringify(settings.b));
  return params.toString();
}

export function noteEffectsParams(query: string, minNights: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(query))
    if (scopeKeys.includes(key)) params.set(key, value);
  params.set('minNights', String(minNights));
  return params.toString();
}

/** `standalone` drafts replace the applied conditions; cohort drafts narrow them further. */
export function optionsParams(query: string, draft: SleepFilters, standalone: boolean): string {
  const params = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(query))
    if (scopeKeys.includes(key) && !(standalone && key === 'conditions')) params.set(key, value);
  params.set('draft', JSON.stringify(draft));
  return params.toString();
}

const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const percentageMetrics = new Set<ComparisonMetric>(['quality', 'regularity', 'efficiency']);

export function comparisonValue(metric: ComparisonMetric, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Not recorded';
  const metadata = numericMetrics[metric];
  const unit = percentageMetrics.has(metric) ? '%' : metadata.unit === 'hours' ? ' h' : ' min';
  return `${decimal.format(value / metadata.scale)}${unit}`;
}

/** Percentage points or minutes, rounded to two decimals: never a signed zero. */
function signedAmount(metric: ComparisonMetric, value: number) {
  const rounded = Number((percentageMetrics.has(metric) ? value : value / 60).toFixed(2));
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return { rounded, text: `${sign}${decimal.format(Math.abs(rounded))}` };
}
const differenceUnit = (metric: ComparisonMetric) => (percentageMetrics.has(metric) ? 'pp' : 'min');

/** Deltas are arithmetic differences, not judgments about health or improvement. */
export function comparisonDelta(metric: ComparisonMetric, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Not available';
  const { rounded, text } = signedAmount(metric, value);
  const arrow = rounded > 0 ? '↑ ' : rounded < 0 ? '↓ ' : '';
  return `${arrow}${text} ${differenceUnit(metric)}`;
}

export function comparisonInterval(metric: ComparisonMetric, interval: MetricEffect['interval']) {
  if (!interval || !Number.isFinite(interval.low) || !Number.isFinite(interval.high))
    return 'Not available';
  return `${signedAmount(metric, interval.low).text} to ${signedAmount(metric, interval.high).text} ${differenceUnit(metric)}`;
}

/** Which way is better for each profiled outcome: falling asleep sooner, snoring less. */
const betterWhen: Record<NoteEffectMetric, 'higher' | 'lower'> = {
  quality: 'higher',
  asleep: 'higher',
  onset: 'lower',
  regularity: 'higher',
  snoring: 'lower',
};

/** Filters hold values of up to 500 characters: a longer note cannot be opened in Compare. */
export function comparable(group: Pick<ComparisonGroup, 'filter' | 'inverseFilter'>): boolean {
  return (
    sleepFiltersSchema.safeParse(group.filter).success &&
    sleepFiltersSchema.safeParse(group.inverseFilter).success
  );
}

const verdicts = { better: 'Better', worse: 'Worse', unclear: 'No clear effect' };

/** What a cell of the note effects says under its difference. */
export function effectVerdict(
  metric: NoteEffectMetric,
  effect: MetricEffect,
  baselineCount: number,
): string {
  if (effect.delta === null) {
    if (!effect.measuredCount) return 'Not recorded';
    return baselineCount ? 'Not recorded on other nights' : 'No other nights';
  }
  const text = verdicts[effectTone(metric, effect.effect)];
  return effect.lowSample ? `${text} · low sample` : text;
}

export function effectTone(
  metric: NoteEffectMetric,
  effect: EffectDirection,
): 'better' | 'worse' | 'unclear' {
  if (effect === 'unclear') return 'unclear';
  return effect === betterWhen[metric] ? 'better' : 'worse';
}

export type ComparisonSort = 'mean' | 'median' | 'delta' | 'count' | 'measuredCount';

export function sortComparisonGroups(
  groups: ComparisonGroup[],
  sort: ComparisonSort,
  direction: 'asc' | 'desc',
): ComparisonGroup[] {
  return [...groups].sort((a, b) => {
    const left = a[sort];
    const right = b[sort];
    // Missing outcomes always follow measured values, regardless of direction.
    if (left === null && right !== null) return 1;
    if (right === null && left !== null) return -1;
    const difference = left === null || right === null ? 0 : left - right;
    return (direction === 'asc' ? difference : -difference) || a.label.localeCompare(b.label, 'en');
  });
}
