import { asc, eq } from 'drizzle-orm';
import {
  trendFields,
  type DashboardQuery,
  type DashboardResponse,
  type OptionsQuery,
  type SleepNight,
  type Summary,
  type TrendPoint,
} from '../src/lib/contracts.js';
import type { FilterOptions } from '../src/lib/filters.js';
import { filterNights, filterOptions, mean, weekday, weekdayLabels } from './conditions.js';
import type { SleepDatabase } from './database.js';
import { nights } from './schema.js';

const sortFields = {
  date: 'wakeTime',
  quality: 'quality',
  asleep: 'asleep',
  inBed: 'inBed',
  regularity: 'regularity',
  snoring: 'snoring',
} as const;

export function readNights(db: SleepDatabase): SleepNight[] {
  return db.select().from(nights).orderBy(asc(nights.wakeTime), asc(nights.id)).all();
}

/** Missing values always follow recorded ones, regardless of direction. */
function compare(
  a: string | number | null,
  b: string | number | null,
  order: 'asc' | 'desc' = 'asc',
): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b === (order === 'asc') ? -1 : 1;
}

export function dashboard(db: SleepDatabase, query: DashboardQuery): DashboardResponse {
  // One full-set predicate keeps summaries, charts, paging and comparisons in agreement.
  const all = readNights(db);
  const filtered = filterNights(all, query);
  const totalAsleep = filtered.reduce((sum, night) => sum + night.asleep, 0);
  const totalInBed = filtered.reduce((sum, night) => sum + night.inBed, 0);
  const summary: Summary = {
    count: filtered.length,
    averageQuality: mean(filtered.map((night) => night.quality)),
    averageAsleep: mean(filtered.map((night) => night.asleep)),
    averageInBed: mean(filtered.map((night) => night.inBed)),
    averageRegularity: mean(filtered.map((night) => night.regularity)),
    averageOnset: mean(filtered.map((night) => night.onset)),
    averageSnoring: mean(filtered.map((night) => night.snoring)),
    efficiency: totalInBed === 0 ? null : (totalAsleep / totalInBed) * 100,
    goalNights: filtered.filter((night) => night.asleep >= 28800).length,
  };
  const pages = Math.max(1, Math.ceil(summary.count / query.pageSize));
  const page = Math.min(query.page, pages);
  const field = sortFields[query.sort];
  const sorted = [...filtered].sort(
    (a, b) => compare(a[field], b[field], query.order) || compare(a.id, b.id),
  );
  const trend = filtered.map(
    (night) => Object.fromEntries(trendFields.map((key) => [key, night[key]])) as TrendPoint,
  );
  const byDay = weekdayLabels.map((): SleepNight[] => []);
  for (const night of filtered) byDay[weekday(night)]!.push(night);
  const weekdays = weekdayLabels.map((label, day) => {
    const group = byDay[day]!;
    return {
      day,
      label,
      count: group.length,
      averageAsleep: mean(group.map((night) => night.asleep)),
      averageQuality: mean(group.map((night) => night.quality)),
    };
  });
  return {
    summary,
    nights: sorted.slice((page - 1) * query.pageSize, page * query.pageSize),
    trend,
    weekdays,
    pagination: { page, pageSize: query.pageSize, total: summary.count, pages },
    dataset: {
      count: all.length,
      firstDate: all[0]?.date ?? null,
      lastDate: all.at(-1)?.date ?? null,
    },
  };
}

export function options(db: SleepDatabase, query: OptionsQuery): FilterOptions {
  const all = readNights(db);
  return filterOptions(filterNights(all, query), query.draft, all);
}

export function findNight(db: SleepDatabase, id: string) {
  return db.select().from(nights).where(eq(nights.id, id)).get();
}
