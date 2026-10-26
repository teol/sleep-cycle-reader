import { and, asc, desc, eq, gte, lte, or, sql } from 'drizzle-orm';
import type {
  DashboardQuery,
  DashboardResponse,
  Summary,
  WeekdayPoint,
} from '../src/lib/contracts.js';
import type { SleepDatabase } from './database.js';
import { nights } from './schema.js';

const sortColumns = {
  date: nights.wakeTime,
  quality: nights.quality,
  asleep: nights.asleep,
  inBed: nights.inBed,
  regularity: nights.regularity,
  snoring: nights.snoring,
};
const weekdayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function dashboard(db: SleepDatabase, query: DashboardQuery): DashboardResponse {
  const search = `%${query.search.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
  const filter = and(
    gte(nights.quality, query.minQuality),
    query.from ? gte(nights.date, query.from) : undefined,
    query.to ? lte(nights.date, query.to) : undefined,
    query.search
      ? or(
          sql`unicode_lower(${nights.notes}) like ${search} escape ${'\\'}`,
          sql`unicode_lower(${nights.city}) like ${search} escape ${'\\'}`,
        )
      : undefined,
  );
  const summary: Summary = db
    .select({
      count: sql<number>`count(*)`,
      averageQuality: sql<number | null>`avg(${nights.quality})`,
      averageAsleep: sql<number | null>`avg(${nights.asleep})`,
      averageInBed: sql<number | null>`avg(${nights.inBed})`,
      averageRegularity: sql<number | null>`avg(${nights.regularity})`,
      averageOnset: sql<number | null>`avg(${nights.onset})`,
      averageSnoring: sql<number | null>`avg(${nights.snoring})`,
      efficiency: sql<
        number | null
      >`100.0 * sum(${nights.asleep}) / nullif(sum(${nights.inBed}), 0)`,
      goalNights: sql<number>`coalesce(sum(case when ${nights.asleep} >= 28800 then 1 else 0 end), 0)`,
    })
    .from(nights)
    .where(filter)
    .get()!;
  const pages = Math.max(1, Math.ceil(summary.count / query.pageSize));
  const page = Math.min(query.page, pages);
  const rows = db
    .select()
    .from(nights)
    .where(filter)
    .orderBy((query.order === 'asc' ? asc : desc)(sortColumns[query.sort]), asc(nights.id))
    .limit(query.pageSize)
    .offset((page - 1) * query.pageSize)
    .all();
  const trend = db
    .select({
      id: nights.id,
      date: nights.date,
      quality: nights.quality,
      asleep: nights.asleep,
      inBed: nights.inBed,
      regularity: nights.regularity,
      snoring: nights.snoring,
    })
    .from(nights)
    .where(filter)
    .orderBy(asc(nights.wakeTime), asc(nights.id))
    .all();
  // SQLite interprets date-only strings directly: no local/UTC conversion is involved.
  const weekday = sql<number>`(cast(strftime('%w', ${nights.date}) as integer) + 6) % 7`;
  const grouped = db
    .select({
      day: weekday,
      count: sql<number>`count(*)`,
      averageAsleep: sql<number | null>`avg(${nights.asleep})`,
      averageQuality: sql<number | null>`avg(${nights.quality})`,
    })
    .from(nights)
    .where(filter)
    .groupBy(weekday)
    .all();
  const weekdays: WeekdayPoint[] = weekdayLabels.map((label, day) => ({
    day,
    label,
    count: 0,
    averageAsleep: null,
    averageQuality: null,
    ...grouped.find((group) => group.day === day),
  }));
  const dataset = db
    .select({
      count: sql<number>`count(*)`,
      firstDate: sql<string | null>`min(${nights.date})`,
      lastDate: sql<string | null>`max(${nights.date})`,
    })
    .from(nights)
    .get()!;
  return {
    summary,
    nights: rows,
    trend,
    weekdays,
    pagination: { page, pageSize: query.pageSize, total: summary.count, pages },
    dataset,
  };
}

export function findNight(db: SleepDatabase, id: string) {
  return db.select().from(nights).where(eq(nights.id, id)).get();
}
