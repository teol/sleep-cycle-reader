import type { DashboardQuery, SleepNight } from '../src/lib/contracts.js';
import {
  conditionLabels,
  normalizeCondition,
  noteTagLabels,
  noteTags,
  type FacetOption,
  type FilterOptions,
  type NumericMetric,
  type SleepFilters,
} from '../src/lib/filters.js';

export const weekdayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function weekday(night: SleepNight): number {
  // The export contains wall-clock dates, not timezone-aware instants.
  return (new Date(`${night.date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function metricValue(night: SleepNight, metric: NumericMetric): number | null {
  return metric === 'efficiency'
    ? night.inBed === 0
      ? null
      : (night.asleep / night.inBed) * 100
    : night[metric];
}

export function mean(values: Array<number | null>): number | null {
  const measured = values.filter((value) => value !== null);
  return measured.length ? measured.reduce((sum, value) => sum + value, 0) / measured.length : null;
}

function matchesPresence(recorded: boolean, presence?: 'recorded' | 'missing'): boolean {
  return !presence || recorded === (presence === 'recorded');
}

function matchesValues(actual: string[], included?: string[], excluded?: string[], all = false) {
  const includes = included?.map(normalizeCondition) ?? [];
  return (
    (!includes.length ||
      (all
        ? includes.every((value) => actual.includes(value))
        : includes.some((value) => actual.includes(value)))) &&
    !(excluded ?? []).some((value) => actual.includes(normalizeCondition(value)))
  );
}

function matchesTime(timestamp: string, from?: string, to?: string): boolean {
  const time = timestamp.slice(11, 16);
  if (from && to && from > to) return time >= from || time <= to;
  return (!from || time >= from) && (!to || time <= to);
}

interface NormalizedConditions {
  tags: string[];
  city: string;
  weather: string;
}

// Comparisons test every night against every group: normalize each row once. Rows are fresh
// objects for every request, so entries are released with them and never go stale.
const normalizedConditions = new WeakMap<SleepNight, NormalizedConditions>();

function normalized(night: SleepNight): NormalizedConditions {
  let conditions = normalizedConditions.get(night);
  if (!conditions) {
    conditions = {
      tags: noteTags(night.notes),
      city: normalizeCondition(night.city ?? ''),
      weather: normalizeCondition(night.weather ?? ''),
    };
    normalizedConditions.set(night, conditions);
  }
  return conditions;
}

export function matchesFilters(night: SleepNight, filters: SleepFilters): boolean {
  if ((filters.from && night.date < filters.from) || (filters.to && night.date > filters.to))
    return false;
  const { tags, city, weather } = normalized(night);
  if (
    !matchesPresence(tags.length > 0, filters.notesPresence) ||
    !matchesPresence(!!city, filters.cityPresence) ||
    !matchesPresence(!!weather, filters.weatherPresence) ||
    !matchesValues(tags, filters.notes, filters.excludedNotes, filters.noteMode === 'all') ||
    !matchesValues([city], filters.cities, filters.excludedCities) ||
    !matchesValues([weather], filters.weather, filters.excludedWeather) ||
    (filters.weekdays?.length && !filters.weekdays.includes(weekday(night))) ||
    (filters.snoring && night.didSnore !== (filters.snoring === 'yes')) ||
    !matchesTime(night.bedtime, filters.bedtimeFrom, filters.bedtimeTo) ||
    !matchesTime(night.wakeTime, filters.wakeTimeFrom, filters.wakeTimeTo)
  )
    return false;
  for (const [metric, range] of Object.entries(filters.ranges ?? {})) {
    const value = metricValue(night, metric as NumericMetric);
    if (!matchesPresence(value !== null, range.presence)) return false;
    if (
      (range.min !== undefined || range.max !== undefined) &&
      (value === null ||
        (range.min !== undefined && value < range.min) ||
        (range.max !== undefined && value > range.max))
    )
      return false;
  }
  return true;
}

export function filterNights(rows: SleepNight[], query: DashboardQuery): SleepNight[] {
  const search = query.search.toLowerCase();
  const advanced = Object.keys(query.conditions).length !== 0;
  return rows.filter(
    (night) =>
      night.quality >= query.minQuality &&
      (!query.from || night.date >= query.from) &&
      (!query.to || night.date <= query.to) &&
      (!search ||
        night.notes.toLowerCase().includes(search) ||
        (night.city ?? '').toLowerCase().includes(search)) &&
      (!advanced || matchesFilters(night, query.conditions)),
  );
}

export function facetOptions(
  rows: SleepNight[],
  field: 'notes' | 'city' | 'weather',
): FacetOption[] {
  const options = new Map<string, FacetOption>();
  for (const night of rows) {
    const raw = night[field] ?? '';
    for (const { value, label } of field === 'notes'
      ? noteTagLabels(raw)
      : conditionLabels([raw])) {
      const option = options.get(value);
      if (option) option.count++;
      else options.set(value, { value, label, count: 1 });
    }
  }
  return [...options.values()].sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
}

type Facet = 'notes' | 'cities' | 'weather';
const facets = {
  notes: { field: 'notes', excluded: 'excludedNotes' },
  cities: { field: 'city', excluded: 'excludedCities' },
  weather: { field: 'weather', excluded: 'excludedWeather' },
} as const;

/** `all` provides stable labels and keeps selected values listed when no night is left for them. */
export function filterOptions(
  rows: SleepNight[],
  draft: SleepFilters = {},
  all: SleepNight[] = rows,
): FilterOptions {
  const without = (...rules: Array<keyof SleepFilters>) => {
    const others = { ...draft };
    for (const rule of rules) delete others[rule];
    if (!Object.keys(others).length) return rows;
    return rows.filter((night) => matchesFilters(night, others));
  };
  const choices = (nights: SleepNight[], field: 'notes' | 'city' | 'weather', used?: string[]) => {
    const options = facetOptions(nights, field);
    // With every night in its original order, the labels and counts are already complete.
    if (nights.length === all.length && nights.every((night, i) => night === all[i]))
      return options;
    const counts = new Map(options.map(({ value, count }) => [value, count]));
    const kept = new Set(used?.map(normalizeCondition));
    return facetOptions(all, field)
      .map((option) => ({ ...option, count: counts.get(option.value) ?? 0 }))
      .filter((option) => option.count > 0 || kept.has(option.value));
  };
  const included = (key: Facet) =>
    choices(
      // Matching all tags narrows further with each tag, unlike a choice between alternatives.
      key === 'notes' && draft.noteMode === 'all' ? without() : without(key),
      facets[key].field,
      draft[key],
    );
  const excluded = (key: Facet) =>
    choices(without(facets[key].excluded), facets[key].field, draft[facets[key].excluded]);
  const weekdays = weekdayLabels.map(() => 0);
  for (const night of without('weekdays')) weekdays[weekday(night)]! += 1;
  const snoring = { yes: 0, no: 0 };
  for (const night of without('snoring')) snoring[night.didSnore ? 'yes' : 'no'] += 1;
  const available = {
    notes: included('notes'),
    cities: included('cities'),
    weather: included('weather'),
  };
  return {
    ...available,
    excluded:
      Object.keys(draft).length === 0
        ? available
        : {
            notes: excluded('notes'),
            cities: excluded('cities'),
            weather: excluded('weather'),
          },
    weekdays,
    snoring,
    matching: without().length,
  };
}
