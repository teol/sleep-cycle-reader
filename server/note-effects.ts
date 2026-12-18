import type { NoteEffectsQuery, SleepNight } from '../src/lib/contracts.js';
import {
  noteEffectMetrics,
  type MetricEffect,
  type NoteEffect,
  type NoteEffectMetric,
  type NoteEffectsResponse,
} from '../src/lib/filters.js';
import { delta, groupDefinitions, lowSample, measuredValues, metricStats } from './comparison.js';
import { filterNights, matchesFilters } from './conditions.js';
import { readNights } from './dashboard.js';
import type { SleepDatabase } from './database.js';
import { effectDirection, welchInterval } from './statistics.js';

function metricEffect(
  members: SleepNight[],
  complement: SleepNight[],
  metric: NoteEffectMetric,
): MetricEffect {
  const values = measuredValues(members, metric);
  const others = measuredValues(complement, metric);
  const stats = metricStats(members, metric, values);
  const baseline = metricStats(complement, metric, others);
  const interval = welchInterval(values, others);
  return {
    ...stats,
    baseline,
    delta: delta(stats, baseline),
    interval,
    effect: effectDirection(interval),
    lowSample: lowSample(stats, baseline),
  };
}

/** Each note against the other nights in view, on several outcomes: one pass over the nights per note. */
export function noteEffects(db: SleepDatabase, query: NoteEffectsQuery): NoteEffectsResponse {
  const rows = filterNights(readNights(db), query);
  const notes: NoteEffect[] = [];
  // The last definition is the nights without notes, which is not a note.
  for (const definition of groupDefinitions(rows, 'note').filter(({ key }) => key !== '')) {
    const members: SleepNight[] = [];
    const complement: SleepNight[] = [];
    for (const night of rows)
      (matchesFilters(night, definition.filter) ? members : complement).push(night);
    if (members.length < query.minNights) continue;
    notes.push({
      ...definition,
      count: members.length,
      baselineCount: complement.length,
      effects: Object.fromEntries(
        noteEffectMetrics.map((metric) => [metric, metricEffect(members, complement, metric)]),
      ) as NoteEffect['effects'],
    });
  }
  return { metrics: [...noteEffectMetrics], count: rows.length, notes };
}
