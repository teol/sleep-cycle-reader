import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { welchInterval } from '../server/statistics.js';
import type { FilterOptions, NoteEffectsResponse } from '../src/lib/filters.js';
import { csv, multipartBody, type SyntheticRow } from './fixtures/synthetic.js';

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function app(rows: SyntheticRow[]) {
  const instance = await createApp({ databasePath: ':memory:' });
  cleanup.push(() => instance.close());
  const response = await instance.inject({
    method: 'POST',
    url: '/api/import',
    ...multipartBody([{ content: csv(rows) }]),
  });
  expect(response.statusCode, response.body).toBe(200);
  return instance;
}

async function effects(instance: Awaited<ReturnType<typeof app>>, query = '') {
  const response = await instance.inject(`/api/note-effects${query}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<NoteEffectsResponse>();
}

function night(day: number, overrides: SyntheticRow = {}): SyntheticRow {
  const date = `2024-03-${String(day).padStart(2, '0')}`;
  return { 'Went to bed': `${date} 00:00:00`, 'Woke up': `${date} 08:00:00`, ...overrides };
}

describe('Welch interval of a difference of means', () => {
  it('matches a hand calculation with 4 degrees of freedom', () => {
    // Means 2 and 5, variances 1 and 1: standard error √(1/3 + 1/3), df = 4, t(0.975, 4) = 2.7764.
    const interval = welchInterval([1, 2, 3], [4, 5, 6])!;
    expect(interval.low).toBeCloseTo(-5.2669, 3);
    expect(interval.high).toBeCloseTo(-0.7331, 3);
  });

  it('uses fractional degrees of freedom when the spreads differ', () => {
    // Variances 2.5 and 4: df = 1.8333² / (0.5²/4 + 1.3333²/2) = 3.5328, t(0.975) = 2.9274.
    const interval = welchInterval([1, 2, 3, 4, 5], [2, 4, 6])!;
    expect(interval.low).toBeCloseTo(-4.9637, 3);
    expect(interval.high).toBeCloseTo(2.9637, 3);
  });

  it('needs two values on each side, and is exact when neither side varies', () => {
    expect(welchInterval([3], [1, 2, 3])).toBeNull();
    expect(welchInterval([1, 2], [])).toBeNull();
    expect(welchInterval([4, 4], [1, 1, 1])).toEqual({ low: 3, high: 3 });
  });
});

describe('note effects API', () => {
  // Coffee: quality 60, 65, 70 against 85, 90, 95; onset 1200, 1500, 1800 s against 600, 600, 900.
  const sample = [
    night(1, { Notes: 'Coffee', 'Sleep Quality': '60%', 'Asleep after (seconds)': '1200' }),
    night(2, { Notes: 'Coffee', 'Sleep Quality': '65%', 'Asleep after (seconds)': '1500' }),
    night(3, { Notes: 'Coffee: Late', 'Sleep Quality': '70%', 'Asleep after (seconds)': '1800' }),
    night(4, { Notes: 'Late', 'Sleep Quality': '85%', 'Asleep after (seconds)': '600' }),
    night(5, { Notes: '', 'Sleep Quality': '90%', 'Asleep after (seconds)': '600' }),
    night(6, { Notes: '', 'Sleep Quality': '95%', 'Asleep after (seconds)': '900' }),
  ].map((row) => ({ ...row, Regularity: '—' }));

  it('profiles each note against the other nights on several outcomes, with 95% intervals', async () => {
    const result = await effects(await app(sample), '?minNights=1');
    expect(result.metrics).toEqual(['quality', 'asleep', 'onset', 'regularity', 'snoring']);
    expect(result.count).toBe(6);
    expect(result.notes.map((note) => note.key)).toEqual(['coffee', 'late']);
    const coffee = result.notes[0]!;
    expect(coffee).toMatchObject({
      label: 'Coffee',
      count: 3,
      baselineCount: 3,
      filter: { notes: ['coffee'] },
      inverseFilter: { excludedNotes: ['coffee'] },
    });
    // Equal sizes and variances (25): df = 4, margin 2.7764 × √(25/3 + 25/3) = 11.335.
    const quality = coffee.effects.quality;
    expect(quality).toMatchObject({
      count: 3,
      measuredCount: 3,
      mean: 65,
      median: 65,
      baseline: { count: 3, measuredCount: 3, mean: 90, median: 90 },
      delta: -25,
      effect: 'lower',
      lowSample: true,
    });
    expect(quality.interval!.low).toBeCloseTo(-36.335, 2);
    expect(quality.interval!.high).toBeCloseTo(-13.665, 2);
    // Variances 90,000 and 30,000 s²: df = 3.2, t(0.975, 3.2) = 3.0728, standard error 200 s.
    expect(coffee.effects.onset).toMatchObject({ delta: 800, effect: 'higher' });
    expect(coffee.effects.onset.interval!.low).toBeCloseTo(185.43, 1);
    expect(coffee.effects.onset.interval!.high).toBeCloseTo(1414.57, 1);
    // Every night has the same snoring time: no spread, no difference.
    expect(coffee.effects.snoring).toMatchObject({
      delta: 0,
      interval: { low: 0, high: 0 },
      effect: 'unclear',
    });
    // Late: 70 and 85 against 60, 65, 90, 95, the same mean.
    expect(result.notes[1]!.effects.quality).toMatchObject({ delta: 0, effect: 'unclear' });
  });

  it('leaves out a metric that was never recorded', async () => {
    const result = await effects(await app(sample), '?minNights=1');
    expect(result.notes[0]!.effects.regularity).toEqual({
      count: 3,
      measuredCount: 0,
      mean: null,
      median: null,
      baseline: { count: 3, measuredCount: 0, mean: null, median: null },
      delta: null,
      interval: null,
      effect: 'unclear',
      lowSample: true,
    });
  });

  it('splits notes exactly as the filters do', async () => {
    const instance = await app([
      night(1, { Notes: 'Coffee; late|Tea\nCOFFEE , Work: read' }),
      night(2, { Notes: '  Ｃoffee  :Late night' }),
      night(3, { Notes: 'tea|' }),
      night(4, { Notes: '' }),
    ]);
    const options = (await instance.inject('/api/options')).json<FilterOptions>();
    const result = await effects(instance, '?minNights=1');
    expect(result.notes.map(({ key, label, count }) => ({ value: key, label, count }))).toEqual(
      options.notes,
    );
    expect(result.notes.map((note) => note.key)).toEqual([
      'coffee',
      'late',
      'late night',
      'read',
      'tea',
      'work',
    ]);
  });

  it('keeps notes with at least the minimum of nights, five by default', async () => {
    const rows = Array.from({ length: 7 }, (_, index) =>
      night(index + 1, { Notes: index < 5 ? 'Coffee:Late' : 'Late' }),
    );
    const instance = await app(rows);
    expect((await effects(instance)).notes.map((note) => note.key)).toEqual(['coffee', 'late']);
    expect((await effects(instance, '?minNights=6')).notes.map((note) => note.key)).toEqual([
      'late',
    ]);
    expect((await effects(instance, '?minNights=8')).notes).toEqual([]);
  });

  it('has no difference for a note on every night, or with a single night', async () => {
    const all = await effects(
      await app([night(1, { Notes: 'Home' }), night(2, { Notes: 'Home:Tea' })]),
      '?minNights=1',
    );
    const home = all.notes.find((note) => note.key === 'home')!;
    expect(home).toMatchObject({ count: 2, baselineCount: 0 });
    expect(home.effects.quality).toMatchObject({
      measuredCount: 2,
      baseline: { count: 0, measuredCount: 0, mean: null },
      delta: null,
      interval: null,
      effect: 'unclear',
      lowSample: true,
    });
    // One night with Tea against one without: a difference, but no spread to judge it by.
    expect(all.notes.find((note) => note.key === 'tea')!.effects.quality).toMatchObject({
      delta: 0,
      interval: null,
      effect: 'unclear',
    });

    const single = await effects(await app([night(1, { Notes: 'Alone' })]), '?minNights=1');
    expect(single.count).toBe(1);
    expect(single.notes[0]!.effects.asleep).toMatchObject({ delta: null, interval: null });
  });

  it('compares within the period and filters in view, like the comparison', async () => {
    const instance = await app(sample);
    const conditions = encodeURIComponent(JSON.stringify({ excludedNotes: ['late'] }));
    const result = await effects(instance, `?minNights=1&from=2024-03-02&conditions=${conditions}`);
    expect(result.count).toBe(3);
    expect(result.notes).toHaveLength(1);
    // Coffee on the 2nd (65) against the 5th and 6th (90, 95).
    expect(result.notes[0]!).toMatchObject({ key: 'coffee', count: 1, baselineCount: 2 });
    expect(result.notes[0]!.effects.quality.delta).toBe(-27.5);
  });

  it('finds no difference between identical decimal measurements', async () => {
    // Summed naively, thirty values of 80.1 average 80.09999999999995, not 80.1.
    const rows = Array.from({ length: 35 }, (_, index) =>
      night(index + 1, { 'Sleep Quality': '80.1%', Notes: index < 5 ? 'Coffee' : '' }),
    ).map((row, index) => ({
      ...row,
      'Went to bed': `2024-0${1 + Math.floor(index / 28)}-${String((index % 28) + 1).padStart(2, '0')} 00:00:00`,
      'Woke up': `2024-0${1 + Math.floor(index / 28)}-${String((index % 28) + 1).padStart(2, '0')} 08:00:00`,
    }));
    const quality = (await effects(await app(rows))).notes[0]!.effects.quality;
    expect(quality).toMatchObject({
      mean: 80.1,
      baseline: { mean: 80.1 },
      delta: 0,
      interval: { low: 0, high: 0 },
      effect: 'unclear',
    });
  });

  it('stays fast when most notes are free text on a single night', async () => {
    const start = Date.UTC(2010, 0, 1);
    const rows = Array.from({ length: 4000 }, (_, index) => {
      const date = new Date(start + index * 86_400_000).toISOString().slice(0, 10);
      return {
        'Went to bed': `${date} 00:00:00`,
        'Woke up': `${date} 08:00:00`,
        Notes: `Journal entry ${index}${index % 2 ? ':Coffee' : ''}`,
      };
    });
    const instance = await app(rows);
    const started = performance.now();
    const result = await effects(instance);
    const elapsed = performance.now() - started;
    expect(result.notes.map((note) => note.key)).toEqual(['coffee']);
    // Partitioning the nights for each of the 4,000 single-night notes took seconds.
    expect(elapsed).toBeLessThan(1000);
  }, 30_000);

  it('rejects an invalid query', async () => {
    const instance = await app(sample);
    for (const query of [
      '?minNights=0',
      '?minNights=1.5',
      '?conditions={',
      '?from=2024-03-05&to=2024-03-01',
    ]) {
      const response = await instance.inject(`/api/note-effects${query}`);
      expect(response.statusCode, query).toBe(400);
      expect(response.json().error).toMatch(/^Invalid note effects query: /);
    }
  });
});
