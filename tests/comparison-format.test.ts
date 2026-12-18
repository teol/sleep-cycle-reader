import { describe, expect, it } from 'vitest';
import {
  comparisonDelta,
  comparisonInterval,
  comparisonParams,
  comparable,
  effectTone,
  effectVerdict,
  noteEffectsParams,
  comparisonValue,
  optionsParams,
  sortComparisonGroups,
  type ComparisonSettings,
} from '../src/lib/comparison-format.js';
import { comparisonQuerySchema, noteEffectsQuerySchema } from '../src/lib/contracts.js';
import type { ComparisonGroup, ComparisonMetric, MetricEffect } from '../src/lib/filters.js';

const settings: ComparisonSettings = {
  groupBy: 'note',
  metric: 'quality',
  minNights: 3,
  a: { notes: ['coffee & tea'], noteMode: 'all' },
  b: { excludedNotes: ['coffee & tea'] },
};

describe('option count parameters', () => {
  const query =
    'from=2024-01-01&search=tea&page=3&sort=quality&conditions=%7B%22cities%22%3A%5B%5D%7D';
  const draft = { snoring: 'yes' } as const;
  it('replaces applied conditions for the main editor and narrows them for a cohort', () => {
    const main = new URLSearchParams(optionsParams(query, draft, true));
    expect(Object.fromEntries(main)).toEqual({
      from: '2024-01-01',
      search: 'tea',
      draft: '{"snoring":"yes"}',
    });
    const cohort = new URLSearchParams(optionsParams(query, draft, false));
    expect(cohort.get('conditions')).toBe('{"cities":[]}');
    expect(cohort.has('page')).toBe(false);
  });
});

function group(label: string, values: Partial<ComparisonGroup> = {}): ComparisonGroup {
  return {
    key: label,
    label,
    count: 10,
    measuredCount: 8,
    mean: 75,
    median: 74,
    baseline: { count: 20, measuredCount: 18, mean: 70, median: 71 },
    delta: 5,
    lowSample: false,
    filter: { notes: [label] },
    inverseFilter: { excludedNotes: [label] },
    ...values,
  };
}

describe('comparison request parameters', () => {
  it('preserves the full global dashboard scope and encodes independent cohorts', () => {
    const global = new URLSearchParams({
      from: '2024-01-01',
      to: '2024-12-31',
      search: 'late & rainy',
      minQuality: '40',
      conditions: JSON.stringify({ cities: ['montréal'], ranges: { asleep: { min: 25200 } } }),
    });
    const params = new URLSearchParams(comparisonParams(global.toString(), settings));
    for (const [key, value] of global) expect(params.get(key)).toBe(value);
    expect(JSON.parse(params.get('a')!)).toEqual(settings.a);
    expect(JSON.parse(params.get('b')!)).toEqual(settings.b);
    expect(params.get('groupBy')).toBe('note');
    expect(params.get('metric')).toBe('quality');
    expect(params.get('minNights')).toBe('3');
    expect(comparisonQuerySchema.safeParse(Object.fromEntries(params)).success).toBe(true);
  });

  it('drops journal parameters so paging and sorting never change the request', () => {
    const scope = 'from=2024-01-01&minQuality=40&search=late&conditions=%7B%7D';
    const expected = comparisonParams(scope, settings);
    for (const journal of ['sort=asleep&order=asc&page=1&pageSize=10', 'page=4&pageSize=50']) {
      const query = `${scope}&${journal}`;
      const serialized = comparisonParams(query, settings);
      expect(serialized).toBe(expected);
      expect(noteEffectsParams(query, 5)).toBe(noteEffectsParams(scope, 5));
      for (const standalone of [true, false]) {
        expect(optionsParams(query, settings.a, standalone)).toBe(
          optionsParams(scope, settings.a, standalone),
        );
      }
      const params = new URLSearchParams(serialized);
      for (const key of ['sort', 'order', 'page', 'pageSize']) expect(params.has(key)).toBe(false);
    }
  });

  it('replaces existing comparison keys instead of appending duplicate parameters', () => {
    const params = new URLSearchParams(
      comparisonParams(
        'groupBy=city&metric=onset&metric=asleep&minNights=1&a=%7B%7D&b=%7B%7D&search=old&search=new',
        settings,
      ),
    );
    for (const key of ['groupBy', 'metric', 'minNights', 'a', 'b', 'search']) {
      expect(params.getAll(key)).toHaveLength(1);
    }
    expect(params.get('search')).toBe('new');
    expect(params.get('metric')).toBe('quality');
  });

  it('keeps two initially empty cohorts rather than inventing opposite rules', () => {
    const params = new URLSearchParams(comparisonParams('', { ...settings, a: {}, b: {} }));
    expect(params.get('a')).toBe('{}');
    expect(params.get('b')).toBe('{}');
  });

  it('does not mutate cohort filters when serializing', () => {
    const before = JSON.stringify(settings);
    comparisonParams('', settings);
    expect(JSON.stringify(settings)).toBe(before);
  });

  it('allows validation to reject invalid global dates before requesting comparisons', () => {
    const params = new URLSearchParams(comparisonParams('from=2024-12-31&to=2024-01-01', settings));
    expect(comparisonQuerySchema.safeParse(Object.fromEntries(params)).success).toBe(false);
  });
});

describe('comparison values and neutral differences', () => {
  it.each<ComparisonMetric>(['quality', 'regularity', 'efficiency'])(
    'displays %s as percentages and differences as signed percentage points',
    (metric) => {
      expect(comparisonValue(metric, 81.25)).toBe('81.25%');
      expect(comparisonDelta(metric, 2.25)).toBe('↑ +2.25 pp');
      expect(comparisonDelta(metric, -2.25)).toBe('↓ −2.25 pp');
    },
  );

  it.each<ComparisonMetric>(['asleep', 'inBed'])(
    'scales %s seconds to hours, but differences to minutes',
    (metric) => {
      expect(comparisonValue(metric, 27000)).toBe('7.5 h');
      expect(comparisonDelta(metric, 1800)).toBe('↑ +30 min');
      expect(comparisonDelta(metric, -90)).toBe('↓ −1.5 min');
    },
  );

  it.each<ComparisonMetric>(['onset', 'snoring'])(
    'scales %s seconds and differences to minutes',
    (metric) => {
      expect(comparisonValue(metric, 750)).toBe('12.5 min');
      expect(comparisonDelta(metric, 90)).toBe('↑ +1.5 min');
    },
  );

  it('distinguishes real zeros from absent or non-finite results', () => {
    expect(comparisonValue('quality', 0)).toBe('0%');
    expect(comparisonValue('asleep', 0)).toBe('0 h');
    expect(comparisonValue('quality', null)).toBe('Not recorded');
    expect(comparisonValue('quality', NaN)).toBe('Not recorded');
    expect(comparisonValue('quality', Infinity)).toBe('Not recorded');
    expect(comparisonDelta('quality', null)).toBe('Not available');
    expect(comparisonDelta('asleep', NaN)).toBe('Not available');
    expect(comparisonDelta('quality', 0)).toBe('0 pp');
    expect(comparisonDelta('asleep', 0)).toBe('0 min');
  });

  it('does not render misleading signed zero or an arrow for rounded-zero differences', () => {
    expect(comparisonDelta('quality', -0.001)).toBe('0 pp');
    expect(comparisonDelta('asleep', -0.01)).toBe('0 min');
    expect(comparisonDelta('quality', 0.001)).toBe('0 pp');
  });
});

describe('comparison ranking', () => {
  const groups = [
    group('Missing', { mean: null, median: null, delta: null, measuredCount: 0 }),
    group('Lower', { mean: 60, median: 59, delta: -10, count: 12, measuredCount: 10 }),
    group('Higher', { mean: 90, median: 89, delta: 20, count: 6, measuredCount: 5 }),
  ];

  it.each(['asc', 'desc'] as const)('sorts null outcomes last in %s order', (direction) => {
    const sorted = sortComparisonGroups(groups, 'mean', direction);
    expect(sorted[2].label).toBe('Missing');
    expect(sorted[0].label).toBe(direction === 'asc' ? 'Lower' : 'Higher');
  });

  it('supports median, complement delta, night count, and measured count sorting', () => {
    expect(sortComparisonGroups(groups, 'median', 'desc')[0].label).toBe('Higher');
    expect(sortComparisonGroups(groups, 'delta', 'asc')[0].label).toBe('Lower');
    expect(sortComparisonGroups(groups, 'count', 'desc')[0].label).toBe('Lower');
    expect(sortComparisonGroups(groups, 'measuredCount', 'desc')[0].label).toBe('Lower');
  });

  it('breaks tied or missing values by label without changing the API array', () => {
    const original = [
      group('Zebra'),
      group('Alpha'),
      group('No Z', { mean: null }),
      group('No A', { mean: null }),
    ];
    expect(sortComparisonGroups(original, 'mean', 'desc').map((item) => item.label)).toEqual([
      'Alpha',
      'Zebra',
      'No A',
      'No Z',
    ]);
    expect(original.map((item) => item.label)).toEqual(['Zebra', 'Alpha', 'No Z', 'No A']);
  });

  it('handles an empty ranking', () => {
    expect(sortComparisonGroups([], 'mean', 'desc')).toEqual([]);
  });
});

describe('note effects', () => {
  it('requests the global scope and the minimum only', () => {
    const query = 'from=2024-01-01&search=tea&page=3&sort=quality&conditions=%7B%7D';
    const params = new URLSearchParams(noteEffectsParams(query, 7));
    expect(Object.fromEntries(params)).toEqual({
      from: '2024-01-01',
      search: 'tea',
      conditions: '{}',
      minNights: '7',
    });
    expect(noteEffectsQuerySchema.safeParse(Object.fromEntries(params)).success).toBe(true);
  });

  it('judges a clear difference by the direction that is better for each outcome', () => {
    expect(effectTone('quality', 'higher')).toBe('better');
    expect(effectTone('asleep', 'lower')).toBe('worse');
    expect(effectTone('regularity', 'higher')).toBe('better');
    // Falling asleep later and snoring more are worse.
    expect(effectTone('onset', 'higher')).toBe('worse');
    expect(effectTone('snoring', 'lower')).toBe('better');
    expect(effectTone('onset', 'unclear')).toBe('unclear');
  });

  it('writes intervals in the units of the differences', () => {
    expect(comparisonInterval('quality', { low: -36.3, high: -13.7 })).toBe('−36.3 to −13.7 pp');
    expect(comparisonInterval('onset', { low: -60, high: 1414.8 })).toBe('−1 to +23.58 min');
    expect(comparisonInterval('asleep', { low: 0, high: 0 })).toBe('0 to 0 min');
    expect(comparisonInterval('snoring', null)).toBe('Not available');
  });

  it('says why a difference is missing', () => {
    const stats = { count: 6, measuredCount: 6, mean: 80, median: 80 };
    const effect = (values: Partial<MetricEffect>): MetricEffect => ({
      ...stats,
      baseline: stats,
      delta: 2,
      interval: { low: 1, high: 3 },
      effect: 'higher',
      lowSample: false,
      ...values,
    });
    expect(effectVerdict('quality', effect({}), 6)).toBe('Better');
    expect(effectVerdict('onset', effect({ lowSample: true }), 6)).toBe('Worse · low sample');
    const missing = { delta: null, interval: null, effect: 'unclear' } as const;
    expect(effectVerdict('regularity', effect({ ...missing, measuredCount: 0 }), 6)).toBe(
      'Not recorded',
    );
    expect(
      effectVerdict(
        'quality',
        effect({ ...missing, baseline: { ...stats, count: 0, measuredCount: 0 } }),
        0,
      ),
    ).toBe('No other nights');
    // Other nights exist, but none of them recorded this outcome.
    const unrecorded = { ...stats, measuredCount: 0, mean: null, median: null };
    expect(effectVerdict('regularity', effect({ ...missing, baseline: unrecorded }), 6)).toBe(
      'Not recorded on other nights',
    );
  });

  it('opens in Compare only the notes that the filters can hold', () => {
    const note = (key: string) => ({
      filter: { notes: [key] },
      inverseFilter: { excludedNotes: [key] },
    });
    expect(comparable(note('coffee'))).toBe(true);
    expect(comparable(note('a'.repeat(500)))).toBe(true);
    expect(comparable(note('a'.repeat(501)))).toBe(false);
  });
});
