import type { ComparisonQuery, SleepNight } from '../src/lib/contracts.js';
import type {
  ComparisonGroup,
  ComparisonMetric,
  ComparisonResponse,
  GroupKey,
  MetricStats,
  SleepFilters,
} from '../src/lib/filters.js';
import {
  filterNights,
  filterOptions,
  matchesFilters,
  metricValue,
  weekdayLabels,
} from './conditions.js';
import { readNights } from './dashboard.js';
import type { SleepDatabase } from './database.js';
import { stableMean } from './statistics.js';

/** Recorded values in ascending order. */
export function measuredValues(rows: SleepNight[], metric: ComparisonMetric): number[] {
  return rows
    .map((night) => metricValue(night, metric))
    .filter((value) => value !== null)
    .sort((a, b) => a - b);
}

export function metricStats(
  rows: SleepNight[],
  metric: ComparisonMetric,
  measured = measuredValues(rows, metric),
): MetricStats {
  const middle = Math.floor(measured.length / 2);
  return {
    count: rows.length,
    measuredCount: measured.length,
    mean: stableMean(measured),
    median:
      measured.length === 0
        ? null
        : measured.length % 2
          ? measured[middle]!
          : (measured[middle - 1]! + measured[middle]!) / 2,
  };
}

/** Fewer than five measured nights on either side. */
export function lowSample(a: MetricStats, b: MetricStats): boolean {
  return a.measuredCount < 5 || b.measuredCount < 5;
}

export function delta(a: MetricStats, b: MetricStats): number | null {
  return a.mean === null || b.mean === null ? null : a.mean - b.mean;
}

export type GroupDefinition = Pick<ComparisonGroup, 'key' | 'label' | 'filter' | 'inverseFilter'>;

export function groupDefinitions(rows: SleepNight[], groupBy: GroupKey): GroupDefinition[] {
  if (groupBy === 'weekday')
    return weekdayLabels.map((label, day) => ({
      key: String(day),
      label,
      filter: { weekdays: [day] },
      inverseFilter: {
        weekdays: weekdayLabels.map((_, index) => index).filter((index) => index !== day),
      },
    }));
  const options = filterOptions(rows);
  const fields = {
    note: {
      options: options.notes,
      include: 'notes',
      exclude: 'excludedNotes',
      presence: 'notesPresence',
    },
    city: {
      options: options.cities,
      include: 'cities',
      exclude: 'excludedCities',
      presence: 'cityPresence',
    },
    weather: {
      options: options.weather,
      include: 'weather',
      exclude: 'excludedWeather',
      presence: 'weatherPresence',
    },
  } as const;
  const field = fields[groupBy];
  return [
    ...field.options.map(({ value, label }) => ({
      key: value,
      label,
      filter: { [field.include]: [value] } as SleepFilters,
      // Exclusion means no recorded matching value, not proof that the condition was absent.
      inverseFilter: { [field.exclude]: [value] } as SleepFilters,
    })),
    {
      // Normalized recorded values are nonempty, so this key cannot collide with a real value.
      key: '',
      label: groupBy === 'note' ? 'No notes recorded' : 'Not recorded',
      filter: { [field.presence]: 'missing' } as SleepFilters,
      inverseFilter: { [field.presence]: 'recorded' } as SleepFilters,
    },
  ];
}

export function comparison(db: SleepDatabase, query: ComparisonQuery): ComparisonResponse {
  const rows = filterNights(readNights(db), query);
  const groups: ComparisonGroup[] = [];
  for (const definition of groupDefinitions(rows, query.groupBy)) {
    const members: SleepNight[] = [];
    const complement: SleepNight[] = [];
    for (const night of rows) {
      (matchesFilters(night, definition.filter) ? members : complement).push(night);
    }
    if (members.length < query.minNights) continue;
    const stats = metricStats(members, query.metric);
    const baseline = metricStats(complement, query.metric);
    groups.push({
      ...definition,
      ...stats,
      baseline,
      delta: delta(stats, baseline),
      lowSample: lowSample(stats, baseline),
    });
  }
  const aRows = rows.filter((night) => matchesFilters(night, query.a));
  const bRows = rows.filter((night) => matchesFilters(night, query.b));
  const aIds = new Set(aRows.map((night) => night.id));
  const a = metricStats(aRows, query.metric);
  const b = metricStats(bRows, query.metric);
  return {
    metric: query.metric,
    groupBy: query.groupBy,
    overall: metricStats(rows, query.metric),
    groups,
    cohorts: {
      a,
      b,
      overlap: bRows.filter((night) => aIds.has(night.id)).length,
      delta: delta(a, b),
    },
  };
}
