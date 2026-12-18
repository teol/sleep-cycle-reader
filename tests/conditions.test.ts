import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import type { DashboardResponse } from '../src/lib/contracts.js';
import {
  numericMetricKeys,
  type ComparisonResponse,
  type FilterOptions,
  type NumericMetric,
  type SleepFilters,
} from '../src/lib/filters.js';
import { csv, multipartBody, type SyntheticRow } from './fixtures/synthetic.js';

const instances: Awaited<ReturnType<typeof createApp>>[] = [];
afterEach(async () => {
  for (const instance of instances.splice(0)) await instance.close();
});

const rows: SyntheticRow[] = [
  {
    'Sleep Quality': '20%',
    'Time asleep (seconds)': '100',
    'Time in bed (seconds)': '200',
    'Asleep after (seconds)': '100',
    Regularity: '—',
    'Did snore': 'false',
    'Snore time (seconds)': '0',
    Notes: '  Coffee : Late   Meal :ＣＯＦＦＥＥ: coffee ; Evening Walk|Café\nReading,Travel',
    City: ' New  York ',
    'Weather type': ' Clear  Sky ',
  },
  {
    'Sleep Quality': '40%',
    'Time asleep (seconds)': '150',
    'Time in bed (seconds)': '200',
    'Asleep after (seconds)': '200',
    Regularity: '60%',
    'Did snore': 'true',
    Notes: 'coffee:Evening Walk',
    City: 'NEW YORK',
    'Weather type': 'clear sky',
  },
  {
    'Sleep Quality': '60%',
    'Time asleep (seconds)': '200',
    'Time in bed (seconds)': '400',
    'Asleep after (seconds)': '300',
    Regularity: '80%',
    'Did snore': 'false',
    'Snore time (seconds)': '0',
    Notes: 'Late meal',
    City: 'York',
    'Weather type': 'Rain',
  },
  {
    'Sleep Quality': '80%',
    'Time asleep (seconds)': '0',
    'Time in bed (seconds)': '0',
    'Asleep after (seconds)': '0',
    Regularity: '—',
    'Did snore': 'true',
    'Snore time (seconds)': '60',
    Notes: '',
    City: '—',
    'Weather type': '—',
  },
  {
    'Sleep Quality': '100%',
    'Time asleep (seconds)': '90',
    'Time in bed (seconds)': '100',
    'Asleep after (seconds)': '400',
    Regularity: '100%',
    'Did snore': 'true',
    'Snore time (seconds)': '240',
    Notes: ' Tea : TEA ',
    City: 'Yorkshire',
    'Weather type': 'RAIN',
  },
  {
    'Sleep Quality': '30%',
    'Time asleep (seconds)': '200',
    'Time in bed (seconds)': '200',
    'Asleep after (seconds)': '500',
    Regularity: '0%',
    'Did snore': 'false',
    'Snore time (seconds)': '0',
    Notes: 'COFFEE',
    City: 'New York',
    'Weather type': 'Cloudy',
  },
  {
    'Sleep Quality': '70%',
    'Time asleep (seconds)': '300',
    'Time in bed (seconds)': '600',
    'Asleep after (seconds)': '600',
    Regularity: '40%',
    'Did snore': 'false',
    'Snore time (seconds)': '0',
    Notes: ' : ; | \n',
    City: '',
    'Weather type': '',
  },
].map((row, index) => ({
  'Went to bed': `2024-01-${String(index + 7).padStart(2, '0')} ${['23:00', '00:30', '01:00', '21:00', '22:00', '23:30', '02:00'][index]}:00`,
  'Woke up': `2024-01-${String(index + 8).padStart(2, '0')} ${['07:00', '00:30', '08:00', '06:00', '09:00', '01:00', '10:00'][index]}:00`,
  ...row,
}));

async function setup(data: SyntheticRow[] = rows) {
  const instance = await createApp({ databasePath: ':memory:' });
  instances.push(instance);
  if (data.length) {
    const response = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([{ content: csv(data) }]),
    });
    expect(response.statusCode, response.body).toBe(200);
  }
  return instance;
}

type App = Awaited<ReturnType<typeof setup>>;
function queryString(query: Record<string, unknown>) {
  return new URLSearchParams(
    Object.entries(query).map(
      ([key, value]) =>
        [key, typeof value === 'object' ? JSON.stringify(value) : String(value)] as [
          string,
          string,
        ],
    ),
  ).toString();
}
async function dashboard(
  instance: App,
  conditions: SleepFilters = {},
  query: Record<string, unknown> = {},
) {
  const response = await instance.inject(`/api/dashboard?${queryString({ conditions, ...query })}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<DashboardResponse>();
}
async function options(
  instance: App,
  draft: SleepFilters = {},
  query: Record<string, unknown> = {},
) {
  const response = await instance.inject(`/api/options?${queryString({ draft, ...query })}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<FilterOptions>();
}
async function compare(instance: App, query: Record<string, unknown> = {}) {
  const response = await instance.inject(`/api/compare?${queryString(query)}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ComparisonResponse>();
}
const dates = (indices: number[]) =>
  indices.map((index) => `2024-01-${String(index + 8).padStart(2, '0')}`);

const filterCases: Array<[string, SleepFilters, number[]]> = [
  ['colon tags and Unicode normalization', { notes: ['  ＣＯＦＦＥＥ  '] }, [0, 1, 5]],
  ['exact notes, not substrings', { notes: ['meal'] }, []],
  ['collapsed whitespace', { notes: ['LATE \t MEAL'] }, [0, 2]],
  ['Unicode accents', { notes: ['CAFE\u0301'] }, [0]],
  ['any notes by default', { notes: ['coffee', 'tea'] }, [0, 1, 4, 5]],
  ['all notes', { notes: ['coffee', 'late meal'], noteMode: 'all' }, [0]],
  ['excluded notes include missing records', { excludedNotes: ['coffee'] }, [2, 3, 4, 6]],
  ['include and exclude intersect', { notes: ['coffee'], excludedNotes: ['late meal'] }, [1, 5]],
  ['conflicting includes and excludes', { notes: ['coffee'], excludedNotes: ['ＣＯＦＦＥＥ'] }, []],
  [
    'empty lists do not constrain',
    { notes: [], excludedNotes: [], cities: [], weather: [], weekdays: [] },
    [0, 1, 2, 3, 4, 5, 6],
  ],
  ['exact normalized city', { cities: ['ＮＥＷ  YORK'] }, [0, 1, 5]],
  ['city is not substring', { cities: ['YORK'] }, [2]],
  ['city exclusion', { excludedCities: ['new york'] }, [2, 3, 4, 6]],
  [
    'city include and exclude',
    { cities: ['new york', 'york'], excludedCities: ['YORK'] },
    [0, 1, 5],
  ],
  ['exact normalized weather', { weather: ['CLEAR   SKY'] }, [0, 1]],
  ['weather is not substring', { weather: ['clear'] }, []],
  ['weather exclusion', { excludedWeather: ['rain'] }, [0, 1, 3, 5, 6]],
  ['weather include and exclude', { weather: ['rain', 'cloudy'], excludedWeather: ['RAIN'] }, [5]],
  ['missing notes', { notesPresence: 'missing' }, [3, 6]],
  ['recorded notes', { notesPresence: 'recorded' }, [0, 1, 2, 4, 5]],
  ['missing city', { cityPresence: 'missing' }, [3, 6]],
  ['recorded city', { cityPresence: 'recorded' }, [0, 1, 2, 4, 5]],
  ['missing weather', { weatherPresence: 'missing' }, [3, 6]],
  ['recorded weather', { weatherPresence: 'recorded' }, [0, 1, 2, 4, 5]],
  ['presence intersects inclusion', { notesPresence: 'missing', notes: ['coffee'] }, []],
  ['Monday-zero wake weekdays', { weekdays: [0, 6] }, [0, 6]],
  ['snoring yes', { snoring: 'yes' }, [1, 3, 4]],
  ['snoring no', { snoring: 'no' }, [0, 2, 5, 6]],
  ['numeric inclusive endpoints', { ranges: { quality: { min: 40, max: 80 } } }, [1, 2, 3, 6]],
  ['nullable bounds skip null', { ranges: { regularity: { min: 0, max: 60 } } }, [1, 5, 6]],
  ['numeric missing', { ranges: { regularity: { presence: 'missing' } } }, [0, 3]],
  [
    'numeric recorded includes zero',
    { ranges: { regularity: { presence: 'recorded' } } },
    [1, 2, 4, 5, 6],
  ],
  ['derived efficiency bounds', { ranges: { efficiency: { min: 50, max: 75 } } }, [0, 1, 2, 6]],
  [
    'derived efficiency missing at bed zero',
    { ranges: { efficiency: { presence: 'missing' } } },
    [3],
  ],
  [
    'derived efficiency recorded',
    { ranges: { efficiency: { presence: 'recorded' } } },
    [0, 1, 2, 4, 5, 6],
  ],
  ['wrapped bedtime inclusive', { bedtimeFrom: '23:00', bedtimeTo: '01:00' }, [0, 1, 2, 5]],
  ['bedtime lower bound only', { bedtimeFrom: '23:00' }, [0, 5]],
  ['bedtime upper bound only', { bedtimeTo: '01:00' }, [1, 2]],
  ['same bedtime endpoint', { bedtimeFrom: '23:00', bedtimeTo: '23:00' }, [0]],
  ['wrapped wake time', { wakeTimeFrom: '23:00', wakeTimeTo: '01:00' }, [1, 5]],
  ['normal wake time inclusive', { wakeTimeFrom: '07:00', wakeTimeTo: '09:00' }, [0, 2, 4]],
  ['wake lower bound only', { wakeTimeFrom: '09:00' }, [4, 6]],
  ['wake upper bound only', { wakeTimeTo: '01:00' }, [1, 5]],
  ['condition dates inclusive', { from: '2024-01-09', to: '2024-01-12' }, [1, 2, 3, 4]],
  [
    'all condition kinds intersect',
    {
      notes: ['coffee'],
      excludedNotes: ['late meal'],
      cities: ['new york'],
      weather: ['clear sky'],
      weekdays: [1],
      snoring: 'yes',
      ranges: { quality: { min: 40, max: 40 } },
      bedtimeFrom: '23:00',
      bedtimeTo: '01:00',
      wakeTimeTo: '01:00',
    },
    [1],
  ],
];

describe('condition filtering', () => {
  it.each(filterCases)('%s', async (_label, filters, indices) => {
    const instance = await setup();
    const result = await dashboard(instance, filters, { sort: 'date', order: 'asc' });
    expect(result.nights.map((night) => night.date)).toEqual(dates(indices));
    expect(result.summary.count).toBe(indices.length);
    expect(result.trend.map((night) => night.date)).toEqual(dates(indices));
    expect(result.weekdays.reduce((sum, day) => sum + day.count, 0)).toBe(indices.length);
    expect(result.pagination.total).toBe(indices.length);
    expect((await compare(instance, { conditions: filters })).overall.count).toBe(indices.length);
  });

  it('ANDs legacy query, condition dates, and all conditions before any pagination', async () => {
    const instance = await setup();
    const conditions: SleepFilters = { notes: ['coffee'], from: '2024-01-08', to: '2024-01-13' };
    const query = {
      from: '2024-01-09',
      to: '2024-01-14',
      minQuality: 30,
      search: 'NEW YORK',
      pageSize: 1,
      page: 9,
    };
    const result = await dashboard(instance, conditions, query);
    expect(result.summary.count).toBe(2);
    expect(result.summary.averageQuality).toBe(35);
    expect(result.trend.map((night) => night.date)).toEqual(dates([1, 5]));
    expect(result.pagination).toEqual({ page: 2, pageSize: 1, total: 2, pages: 2 });
    expect(result.dataset).toEqual({ count: 7, firstDate: '2024-01-08', lastDate: '2024-01-14' });
    const comparison = await compare(instance, { conditions, ...query });
    expect(comparison.overall).toEqual({ count: 2, measuredCount: 2, mean: 35, median: 35 });
    expect(comparison.groups.find((group) => group.key === 'coffee')?.count).toBe(2);
    expect(
      (await dashboard(instance, { from: '2024-01-14' }, { to: '2024-01-10' })).summary.count,
    ).toBe(0);
  });

  it('returns global per-night facets with original-case labels and untouched raw notes', async () => {
    const instance = await setup();
    const full = await options(instance);
    expect(full.notes).toEqual([
      { value: 'café', label: 'Café', count: 1 },
      { value: 'coffee', label: 'Coffee', count: 3 },
      { value: 'evening walk', label: 'Evening Walk', count: 2 },
      { value: 'late meal', label: 'Late Meal', count: 2 },
      { value: 'reading', label: 'Reading', count: 1 },
      { value: 'tea', label: 'Tea', count: 1 },
      { value: 'travel', label: 'Travel', count: 1 },
    ]);
    expect(full.cities).toEqual([
      { value: 'new york', label: 'New York', count: 3 },
      { value: 'york', label: 'York', count: 1 },
      { value: 'yorkshire', label: 'Yorkshire', count: 1 },
    ]);
    expect(full.weather).toEqual([
      { value: 'clear sky', label: 'Clear Sky', count: 2 },
      { value: 'cloudy', label: 'Cloudy', count: 1 },
      { value: 'rain', label: 'Rain', count: 2 },
    ]);
    expect(full.excluded).toEqual({
      notes: full.notes,
      cities: full.cities,
      weather: full.weather,
    });
    expect(full.weekdays).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(full.snoring).toEqual({ yes: 3, no: 4 });
    expect(full.matching).toBe(7);
    const original = (await dashboard(instance)).nights.find(
      (night) => night.date === '2024-01-08',
    )!;
    expect(original.notes).toBe(rows[0]!.Notes);
    expect((await instance.inject(`/api/nights/${original.id}`)).json().notes).toBe(original.notes);
  });

  const counted = (choices: FilterOptions['notes']) =>
    Object.fromEntries(choices.map(({ value, count }) => [value, count]));

  it('keeps global labels for both lists when the first spelling is outside the date range', async () => {
    const instance = await setup();
    const scope = { from: '2024-01-09', to: '2024-01-09' };
    const choices = await options(instance, {}, scope);
    expect(choices.notes).toEqual([
      { value: 'coffee', label: 'Coffee', count: 1 },
      { value: 'evening walk', label: 'Evening Walk', count: 1 },
    ]);
    expect(choices.cities).toEqual([{ value: 'new york', label: 'New York', count: 1 }]);
    expect(choices.weather).toEqual([{ value: 'clear sky', label: 'Clear Sky', count: 1 }]);
    expect(choices.excluded).toEqual({
      notes: choices.notes,
      cities: choices.cities,
      weather: choices.weather,
    });
  });

  it('only offers choices left by the date range, quality and search', async () => {
    const instance = await setup();
    const recent = await options(instance, {}, { from: '2024-01-10', to: '2024-01-12' });
    expect(counted(recent.cities)).toEqual({ york: 1, yorkshire: 1 });
    expect(counted(recent.weather)).toEqual({ rain: 2 });
    expect(counted(recent.notes)).toEqual({ 'late meal': 1, tea: 1 });
    expect(recent.weekdays).toEqual([0, 0, 1, 1, 1, 0, 0]);
    expect(recent.snoring).toEqual({ yes: 2, no: 1 });
    expect(recent.matching).toBe(3);
    const searched = await options(instance, {}, { search: 'tea', minQuality: 90 });
    expect(counted(searched.cities)).toEqual({ yorkshire: 1 });
  });

  it('updates every other list for a draft while keeping alternatives in its own list', async () => {
    const instance = await setup();
    const draft = await options(instance, { cities: ['new york'] });
    expect(counted(draft.cities)).toEqual({ 'new york': 3, york: 1, yorkshire: 1 });
    expect(counted(draft.weather)).toEqual({ 'clear sky': 2, cloudy: 1 });
    expect(draft.weekdays).toEqual([1, 1, 0, 0, 0, 1, 0]);
    expect(draft.snoring).toEqual({ yes: 1, no: 2 });
    expect(draft.matching).toBe(3);

    const weekday = await options(instance, { weekdays: [0], snoring: 'no' });
    expect(weekday.weekdays).toEqual([1, 0, 1, 0, 0, 1, 1]);
    expect(weekday.snoring).toEqual({ yes: 0, no: 1 });

    const ranged = await options(instance, { ranges: { quality: { min: 70 } } });
    expect(counted(ranged.cities)).toEqual({ yorkshire: 1 });
  });

  it('narrows tags further only when all of them must match', async () => {
    const instance = await setup();
    const any = await options(instance, { notes: ['late meal'] });
    expect(counted(any.notes)).toMatchObject({ coffee: 3, 'late meal': 2, tea: 1 });
    const every = await options(instance, { notes: ['late meal'], noteMode: 'all' });
    expect(counted(every.notes)).toEqual({
      café: 1,
      coffee: 1,
      'evening walk': 1,
      'late meal': 2,
      reading: 1,
      travel: 1,
    });
  });

  it('keeps selected values listed, with their label, when no night is left for them', async () => {
    const instance = await setup();
    const draft = await options(
      instance,
      { cities: ['new york'], excludedWeather: ['cloudy'] },
      { from: '2024-01-10', to: '2024-01-12' },
    );
    expect(draft.cities).toContainEqual({ value: 'new york', label: 'New York', count: 0 });
    expect(draft.weather).toEqual([]);
    expect(draft.excluded.weather).toEqual([{ value: 'cloudy', label: 'Cloudy', count: 0 }]);
    expect(draft.matching).toBe(0);
  });

  it('counts what including or excluding a value would really show or remove', async () => {
    const instance = await setup();
    for (const noteMode of ['any', 'all'] as const) {
      const draft: SleepFilters = { excludedNotes: ['late meal'], noteMode };
      const { notes } = await options(instance, draft);
      expect(counted(notes)).toEqual({ coffee: 2, 'evening walk': 1, tea: 1 });
      for (const { value, count } of notes)
        expect((await options(instance, { ...draft, notes: [value] })).matching).toBe(count);
    }

    const draft: SleepFilters = { notes: ['coffee'], excludedNotes: ['late meal'] };
    const { excluded, matching } = await options(instance, draft);
    expect(matching).toBe(2);
    // Late meal keeps the count of the nights it removes, so undoing it is predictable.
    expect(counted(excluded.notes)).toMatchObject({ coffee: 3, 'late meal': 1 });
    expect(excluded.notes.find(({ value }) => value === 'tea')).toBeUndefined();
    expect((await options(instance, { notes: ['coffee'] })).matching).toBe(matching + 1);

    expect((await options(instance, { notesPresence: 'missing' })).notes).toEqual([]);
  });

  it('counts a cohort draft inside the applied conditions', async () => {
    const instance = await setup();
    const cohort = await options(
      instance,
      { from: '2024-01-09' },
      { conditions: { notes: ['coffee'] } },
    );
    expect(counted(cohort.cities)).toEqual({ 'new york': 2 });
    expect(cohort.matching).toBe(2);
  });

  const baselineValues: Record<NumericMetric, number> = {
    quality: 80,
    asleep: 28800,
    inBed: 32400,
    onset: 600,
    regularity: 90,
    snoring: 120,
    otherSnoring: 30,
    coughing: 1.5,
    steps: 4000,
    temperature: -4,
    pressure: 101000,
    breathing: 2.5,
    noise: 30,
    light: 4,
    alertness: 75,
    reactionTime: 0.3,
    accuracy: 95,
    movements: 12,
    efficiency: (28800 / 32400) * 100,
  };
  const optionalColumns: Partial<Record<NumericMetric, keyof SyntheticRow>> = {
    regularity: 'Regularity',
    otherSnoring: 'Not my snoring (seconds)',
    coughing: 'Coughing (per hour)',
    steps: 'Steps',
    temperature: 'Weather temperature (°C)',
    pressure: 'Air Pressure (Pa)',
    breathing: 'Breathing disruptions (per hour)',
    noise: 'Ambient noise (dB)',
    light: 'Ambient light (lux)',
    alertness: 'Alertness score',
    reactionTime: 'Alertness reaction time (seconds)',
    accuracy: 'Alertness accuracy',
    movements: 'Movements per hour',
  };
  it.each(numericMetricKeys)(
    'supports inclusive bounds and presence for %s in stored units',
    async (metric) => {
      const instance = await setup([{}]);
      const value = baselineValues[metric];
      for (const range of [{}, { min: value, max: value }, { presence: 'recorded' as const }]) {
        expect((await dashboard(instance, { ranges: { [metric]: range } })).summary.count).toBe(1);
      }
      for (const range of [
        { min: value + 1 },
        { max: value - 1 },
        { presence: 'missing' as const },
      ]) {
        expect((await dashboard(instance, { ranges: { [metric]: range } })).summary.count).toBe(0);
      }
      const column = optionalColumns[metric];
      if (column) {
        const missing = await setup([{ [column]: '—' }]);
        expect(
          (await dashboard(missing, { ranges: { [metric]: { presence: 'missing' } } })).summary
            .count,
        ).toBe(1);
        expect(
          (await dashboard(missing, { ranges: { [metric]: { presence: 'recorded' } } })).summary
            .count,
        ).toBe(0);
        expect(
          (await dashboard(missing, { ranges: { [metric]: { min: -1000000 } } })).summary.count,
        ).toBe(0);
      }
    },
  );

  it('keeps stable ID ties and facets independent of sort and pagination', async () => {
    const instance = await setup(rows.map((row) => ({ ...row, 'Sleep Quality': '80%' })));
    const full = await dashboard(
      instance,
      { notesPresence: 'recorded' },
      { sort: 'quality', order: 'asc' },
    );
    const ids = full.nights.map((night) => night.id);
    expect(ids).toEqual([...ids].sort());
    const paged: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const result = await dashboard(
        instance,
        { notesPresence: 'recorded' },
        { sort: 'quality', order: 'desc', page, pageSize: 2 },
      );
      paged.push(...result.nights.map((night) => night.id));
      expect(result.summary).toEqual(full.summary);
    }
    expect(paged).toEqual(ids);
  });
});

describe('comparison API', () => {
  it.each([
    ['note', 'coffee', 'coffee'],
    ['city', 'new york', 'NEW YORK'],
    ['weather', 'clear sky', 'clear sky'],
  ])('uses the first %s spelling in the comparison period', async (groupBy, key, label) => {
    const instance = await setup();
    const result = await compare(instance, { groupBy, from: '2024-01-09' });
    expect(result.groups.find((group) => group.key === key)).toMatchObject({ label });
  });

  it('returns explicit disjoint complements for overlapping tags and round-trippable filters', async () => {
    const instance = await setup();
    const result = await compare(instance);
    expect(result.metric).toBe('quality');
    expect(result.groupBy).toBe('note');
    expect(result.overall.count).toBe(7);
    const coffee = result.groups.find((group) => group.key === 'coffee')!;
    expect(coffee).toMatchObject({
      label: 'Coffee',
      count: 3,
      measuredCount: 3,
      mean: 30,
      median: 30,
      baseline: { count: 4, measuredCount: 4, mean: 77.5, median: 75 },
      delta: -47.5,
      lowSample: true,
      filter: { notes: ['coffee'] },
      inverseFilter: { excludedNotes: ['coffee'] },
    });
    expect(result.groups.find((group) => group.key === 'late meal')).toMatchObject({
      count: 2,
      mean: 40,
      median: 40,
      baseline: { count: 5, mean: 64, median: 70 },
    });
    for (const group of result.groups) {
      const members = (await dashboard(instance, group.filter)).nights;
      const complement = (await dashboard(instance, group.inverseFilter)).nights;
      expect(members.length).toBe(group.count);
      expect(complement.length).toBe(group.baseline.count);
      expect(members.length + complement.length).toBe(result.overall.count);
      expect(members.filter((night) => complement.some((other) => night.id === other.id))).toEqual(
        [],
      );
    }
    expect(result.cohorts.overlap).toBe(7);
    expect(result.cohorts.delta).toBe(0);
  });

  it.each(['note', 'city', 'weather'] as const)(
    'includes a distinct missing %s group with presence filters',
    async (groupBy) => {
      const instance = await setup();
      const result = await compare(instance, { groupBy });
      const group = result.groups.find((group) => group.key === '')!;
      const presence = { note: 'notesPresence', city: 'cityPresence', weather: 'weatherPresence' }[
        groupBy
      ];
      expect(group).toMatchObject({
        label: groupBy === 'note' ? 'No notes recorded' : 'Not recorded',
        count: 2,
        mean: 75,
        median: 75,
        baseline: { count: 5, mean: 50, median: 40 },
        filter: { [presence]: 'missing' },
        inverseFilter: { [presence]: 'recorded' },
      });
      for (const entry of result.groups) {
        expect((await dashboard(instance, entry.filter)).summary.count).toBe(entry.count);
        expect((await dashboard(instance, entry.inverseFilter)).summary.count).toBe(
          entry.baseline.count,
        );
      }
      expect(
        (await compare(instance, { groupBy, minNights: 3 })).groups.every(
          (entry) => entry.count >= 3,
        ),
      ).toBe(true);
    },
  );

  it('uses Monday-zero wake weekdays and all-other-weekdays inverse filters', async () => {
    const instance = await setup();
    const result = await compare(instance, { groupBy: 'weekday' });
    expect(result.groups.map((group) => group.key)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(result.groups.map((group) => group.label)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(result.groups[0]).toMatchObject({
      count: 1,
      mean: 20,
      filter: { weekdays: [0] },
      inverseFilter: { weekdays: [1, 2, 3, 4, 5, 6] },
    });
    expect((await compare(instance, { groupBy: 'weekday', minNights: 2 })).groups).toEqual([]);
  });

  it.each([
    ['quality', 30, 30, 3, 77.5],
    ['asleep', 150, 150, 3, 147.5],
    ['inBed', 200, 200, 3, 275],
    ['onset', 800 / 3, 200, 3, 325],
    ['regularity', 30, 30, 2, 220 / 3],
    ['snoring', 40, 0, 3, 75],
    ['efficiency', 75, 75, 3, 190 / 3],
  ] as const)(
    'computes per-night %s means and medians, skipping nulls',
    async (metric, expectedMean, median, measuredCount, baselineMean) => {
      const instance = await setup();
      const result = await compare(instance, { metric });
      const coffee = result.groups.find((group) => group.key === 'coffee')!;
      expect(coffee.mean).toBeCloseTo(expectedMean);
      expect(coffee.median).toBeCloseTo(median);
      expect(coffee.measuredCount).toBe(measuredCount);
      expect(coffee.baseline.mean).toBeCloseTo(baselineMean);
      expect(coffee.delta).toBeCloseTo(expectedMean - baselineMean);
      if (metric === 'efficiency') {
        expect(result.overall.measuredCount).toBe(6);
        expect(result.overall.mean).toBeCloseTo(415 / 6);
        expect(result.overall.median).toBe(62.5);
        const missing = result.groups.find((group) => group.key === '')!;
        expect(missing).toMatchObject({ count: 2, measuredCount: 1, mean: 50, median: 50 });
        const weighted = (await dashboard(instance)).summary.efficiency;
        expect(result.overall.mean).not.toBeCloseTo(weighted!);
      }
    },
  );

  it('intersects cohort dates and overrides with global scope, counts overlapping IDs once', async () => {
    const instance = await setup();
    const result = await compare(instance, {
      from: '2024-01-09',
      to: '2024-01-13',
      minQuality: 30,
      search: 'York',
      conditions: { notesPresence: 'recorded', excludedWeather: ['rain'] },
      a: { from: '2024-01-01', to: '2024-01-09', notes: ['coffee'] },
      b: { from: '2024-01-08', to: '2024-01-14', cities: ['new york'] },
      page: 2,
      pageSize: 1,
    });
    expect(result.overall).toEqual({ count: 2, measuredCount: 2, mean: 35, median: 35 });
    expect(result.cohorts).toEqual({
      a: { count: 1, measuredCount: 1, mean: 40, median: 40 },
      b: { count: 2, measuredCount: 2, mean: 35, median: 35 },
      overlap: 1,
      delta: 5,
    });
    const opposite = await compare(instance, {
      conditions: { notes: ['coffee'] },
      a: { excludedNotes: ['coffee'] },
      b: { notes: ['coffee'] },
    });
    expect(opposite.cohorts.a).toEqual({ count: 0, measuredCount: 0, mean: null, median: null });
    expect(opposite.cohorts.b.count).toBe(3);
    expect(opposite.cohorts.overlap).toBe(0);
    expect(opposite.cohorts.delta).toBeNull();
  });

  it('reports no-data results and null means/deltas for unmeasured or empty sets', async () => {
    const instance = await setup([]);
    expect(await options(instance)).toEqual({
      notes: [],
      cities: [],
      weather: [],
      excluded: { notes: [], cities: [], weather: [] },
      weekdays: [0, 0, 0, 0, 0, 0, 0],
      snoring: { yes: 0, no: 0 },
      matching: 0,
    });
    const empty = await compare(instance);
    const noStats = { count: 0, measuredCount: 0, mean: null, median: null };
    expect(empty).toEqual({
      metric: 'quality',
      groupBy: 'note',
      overall: noStats,
      groups: [],
      cohorts: { a: noStats, b: noStats, overlap: 0, delta: null },
    });
    const nullInstance = await setup(rows.map((row) => ({ ...row, Regularity: '—' })));
    const unmeasured = await compare(nullInstance, { metric: 'regularity' });
    expect(unmeasured.overall).toEqual({ count: 7, measuredCount: 0, mean: null, median: null });
    expect(
      unmeasured.groups.every(
        (group) =>
          group.mean === null && group.median === null && group.delta === null && group.lowSample,
      ),
    ).toBe(true);
    expect(unmeasured.cohorts.delta).toBeNull();
    const zeroBed = await compare(
      await setup([{ 'Time in bed (seconds)': '0', 'Time asleep (seconds)': '0' }]),
      { metric: 'efficiency' },
    );
    expect(zeroBed.overall).toEqual({ count: 1, measuredCount: 0, mean: null, median: null });
    expect(zeroBed.groups[0]!.baseline).toEqual(noStats);
  });

  it('flags low samples by measured counts on either side, not total nights', async () => {
    const data = Array.from({ length: 12 }, (_, index): SyntheticRow => ({
      'Went to bed': `2024-02-${String(index + 1).padStart(2, '0')} 22:00:00`,
      'Woke up': `2024-02-${String(index + 2).padStart(2, '0')} 07:00:00`,
      Notes: index < 6 ? 'Coffee' : 'Tea',
      Regularity: index === 0 || index >= 10 ? '—' : '80%',
    }));
    const instance = await setup(data);
    const quality = await compare(instance);
    expect(quality.groups.every((group) => !group.lowSample)).toBe(true);
    const regularity = await compare(instance, { metric: 'regularity' });
    expect(regularity.groups.find((group) => group.key === 'coffee')).toMatchObject({
      measuredCount: 5,
      baseline: { measuredCount: 4 },
      lowSample: true,
    });
    expect(regularity.groups.find((group) => group.key === 'tea')).toMatchObject({
      measuredCount: 4,
      baseline: { measuredCount: 5 },
      lowSample: true,
    });
    const minCount = await compare(instance, { metric: 'regularity', minNights: 6 });
    expect(minCount.groups).toHaveLength(2);
  });

  it('is stable across pagination/sorting and preserves origin and no-store protections', async () => {
    const instance = await setup();
    expect(
      await compare(instance, { page: 99, pageSize: 1, sort: 'quality', order: 'asc' }),
    ).toEqual(await compare(instance));
    const response = await instance.inject('/api/compare');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(
      (
        await instance.inject({
          url: '/api/compare',
          headers: { origin: 'https://untrusted.example' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await instance.inject({ url: '/api/compare', headers: { host: 'untrusted.example' } }))
        .statusCode,
    ).toBe(403);
    const allowed = await instance.inject({
      url: '/api/compare',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('condition and comparison query validation', () => {
  const invalidFilters = [
    '{bad json',
    'null',
    '[]',
    '1',
    '"coffee"',
    'x'.repeat(16001),
    JSON.stringify({ unknown: true }),
    JSON.stringify({ ranges: { madeUp: { min: 1 } } }),
    JSON.stringify({ ranges: { quality: { min: 80, max: 20 } } }),
    JSON.stringify({ ranges: { quality: { min: 1e10 } } }),
    JSON.stringify({ ranges: { quality: { min: '20' } } }),
    JSON.stringify({ ranges: { quality: { min: null } } }),
    JSON.stringify({ ranges: { quality: { presence: 'missing', min: 0 } } }),
    JSON.stringify({ ranges: { quality: { minimum: 20 } } }),
    JSON.stringify({ from: '2024-02-30' }),
    JSON.stringify({ from: '2024-02-02', to: '2024-02-01' }),
    JSON.stringify({ weekdays: [7] }),
    JSON.stringify({ weekdays: [-1] }),
    JSON.stringify({ weekdays: [1.5] }),
    JSON.stringify({ bedtimeFrom: '24:00' }),
    JSON.stringify({ wakeTimeTo: '9:00' }),
    JSON.stringify({ snoring: true }),
    JSON.stringify({ notes: [''] }),
    JSON.stringify({ noteMode: 'neither' }),
    JSON.stringify({ cityPresence: 'yes' }),
    JSON.stringify({ notes: Array.from({ length: 101 }, () => 'tag') }),
  ];
  it.each(invalidFilters)(
    'rejects invalid serialized filters %# on all filter parameters',
    async (serialized) => {
      const instance = await setup([]);
      for (const [path, parameter] of [
        ['dashboard', 'conditions'],
        ['compare', 'conditions'],
        ['compare', 'a'],
        ['compare', 'b'],
      ]) {
        const response = await instance.inject(
          `/api/${path}?${queryString({ [parameter!]: serialized })}`,
        );
        expect(response.statusCode, response.body).toBe(400);
        expect(response.json().error).toContain(
          path === 'dashboard' ? 'Invalid dashboard query' : 'Invalid comparison query',
        );
      }
    },
  );
  it.each([
    { groupBy: 'invalid' },
    { metric: 'steps' },
    { minNights: 0 },
    { minNights: 1.5 },
    { minNights: 100001 },
    { pageSize: 101 },
    { from: '2024-02-02', to: '2024-02-01' },
  ])('rejects invalid comparison options %j', async (query) => {
    const response = await (await setup([])).inject(`/api/compare?${queryString(query)}`);
    expect(response.statusCode).toBe(400);
  });
  it('rejects repeated serialized-filter query keys', async () => {
    const instance = await setup([]);
    for (const path of ['dashboard', 'options', 'compare']) {
      expect(
        (await instance.inject(`/api/${path}?conditions=%7B%7D&conditions=%7B%7D`)).statusCode,
      ).toBe(400);
    }
  });
});
