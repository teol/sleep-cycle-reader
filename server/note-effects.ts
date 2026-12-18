import type { NoteEffectsQuery, SleepNight } from '../src/lib/contracts.js';
import {
  noteEffectMetrics,
  noteTags,
  type MetricEffect,
  type NoteEffect,
  type NoteEffectMetric,
  type NoteEffectsResponse,
} from '../src/lib/filters.js';
import { delta, groupDefinitions, lowSample, measuredValues, metricStats } from './comparison.js';
import { filterNights } from './conditions.js';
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

/**
 * Each note against the other nights in view, on several outcomes. The nights of every note are
 * indexed in one pass, so free-text notes on a single night cost nothing more than reading them;
 * only the notes with enough nights then go through the nights again.
 */
export function noteEffects(db: SleepDatabase, query: NoteEffectsQuery): NoteEffectsResponse {
  const rows = filterNights(readNights(db), query);
  // The same tags as `definition.filter` matches: `noteTags` is what the filters compare with.
  const nightsByNote = new Map<string, Set<SleepNight>>();
  for (const night of rows)
    for (const tag of noteTags(night.notes)) {
      const nights = nightsByNote.get(tag);
      if (nights) nights.add(night);
      else nightsByNote.set(tag, new Set([night]));
    }
  const notes: NoteEffect[] = [];
  // The last definition is the nights without notes, which is not a note.
  for (const definition of groupDefinitions(rows, 'note').filter(({ key }) => key !== '')) {
    const tagged = nightsByNote.get(definition.key);
    if (!tagged || tagged.size < query.minNights) continue;
    const members: SleepNight[] = [];
    const complement: SleepNight[] = [];
    for (const night of rows) (tagged.has(night) ? members : complement).push(night);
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
