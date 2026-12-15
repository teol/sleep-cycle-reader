import { z } from 'zod';

export const numericMetrics = {
  quality: { label: 'Sleep quality', unit: '%', scale: 1, min: 0, max: 100 },
  asleep: { label: 'Time asleep', unit: 'hours', scale: 3600, min: 0 },
  inBed: { label: 'Time in bed', unit: 'hours', scale: 3600, min: 0 },
  onset: { label: 'Time to fall asleep', unit: 'minutes', scale: 60, min: 0 },
  regularity: { label: 'Regularity', unit: '%', scale: 1, min: 0, max: 100 },
  snoring: { label: 'Snoring time', unit: 'minutes', scale: 60, min: 0 },
  otherSnoring: { label: 'Other snoring', unit: 'minutes', scale: 60, min: 0 },
  coughing: { label: 'Coughing', unit: '/ hour', scale: 1, min: 0 },
  steps: { label: 'Steps', unit: 'steps', scale: 1, min: 0 },
  temperature: { label: 'Temperature', unit: '°C', scale: 1, min: -100, max: 100 },
  pressure: { label: 'Air pressure', unit: 'hPa', scale: 100, min: 0 },
  breathing: { label: 'Breathing disruptions', unit: '/ hour', scale: 1, min: 0 },
  noise: { label: 'Ambient noise', unit: 'dB', scale: 1, min: 0 },
  light: { label: 'Ambient light', unit: 'lux', scale: 1, min: 0 },
  alertness: { label: 'Alertness score', unit: 'score', scale: 1, min: 0, max: 100 },
  reactionTime: { label: 'Reaction time', unit: 'seconds', scale: 1, min: 0 },
  accuracy: { label: 'Alertness accuracy', unit: '%', scale: 1, min: 0, max: 100 },
  movements: { label: 'Movements', unit: '/ hour', scale: 1, min: 0 },
  efficiency: { label: 'Sleep efficiency', unit: '%', scale: 1, min: 0, max: 100 },
} as const;
export type NumericMetric = keyof typeof numericMetrics;
export const numericMetricKeys = Object.keys(numericMetrics) as [NumericMetric, ...NumericMetric[]];
const rangeSchema = z
  .object({
    min: z.number().finite().min(-1e9).max(1e9).optional(),
    max: z.number().finite().min(-1e9).max(1e9).optional(),
    presence: z.enum(['recorded', 'missing']).optional(),
  })
  .strict()
  .refine((range) => range.min === undefined || range.max === undefined || range.min <= range.max, {
    message: 'Minimum must not exceed maximum.',
  })
  .refine(
    (range) => range.presence !== 'missing' || (range.min === undefined && range.max === undefined),
    {
      message: 'Missing measurements cannot have numeric bounds.',
    },
  );
const values = z.array(z.string().trim().min(1).max(500)).max(100);
const presence = z.enum(['recorded', 'missing']).optional();
const time = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm.')
  .optional();
export const sleepFiltersSchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    notes: values.optional(),
    noteMode: z.enum(['any', 'all']).optional(),
    excludedNotes: values.optional(),
    cities: values.optional(),
    excludedCities: values.optional(),
    weather: values.optional(),
    excludedWeather: values.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    snoring: z.enum(['yes', 'no']).optional(),
    notesPresence: presence,
    cityPresence: presence,
    weatherPresence: presence,
    bedtimeFrom: time,
    bedtimeTo: time,
    wakeTimeFrom: time,
    wakeTimeTo: time,
    ranges: z.partialRecord(z.enum(numericMetricKeys), rangeSchema).optional(),
  })
  .strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'Start date must not be after end date.',
    path: ['to'],
  });
export type SleepFilters = z.infer<typeof sleepFiltersSchema>;
export type MetricRange = z.infer<typeof rangeSchema>;

export function serializedFiltersSchema() {
  return z.preprocess((value, ctx) => {
    if (value === undefined) return {};
    if (typeof value !== 'string' || value.length > 16000) {
      ctx.addIssue({
        code: 'custom',
        message: 'Expected a JSON filters object (at most 16000 characters).',
      });
      return z.NEVER;
    }
    try {
      return JSON.parse(value);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Filters must be valid JSON.' });
      return z.NEVER;
    }
  }, sleepFiltersSchema);
}

export interface FacetOption {
  value: string;
  label: string;
  count: number;
}
/**
 * Choices left by the other filters. A list ignores the values already included in it, so
 * alternatives to a selection stay available: a count is the number of nights that choosing only
 * this value would show. Tags that must all match are the exception, since each one narrows further.
 */
export interface FilterOptions {
  notes: FacetOption[];
  cities: FacetOption[];
  weather: FacetOption[];
  /** Nights that excluding each value removes, whatever else is excluded from the same list. */
  excluded: Record<'notes' | 'cities' | 'weather', FacetOption[]>;
  /** Monday first, always seven entries. */
  weekdays: number[];
  snoring: { yes: number; no: number };
  /** Nights matching every rule. */
  matching: number;
}

/** Sleep Cycle joins recorded note tags with colons; also accept common export separators. */
export function noteTags(notes: string): string[] {
  return [
    ...new Set(
      notes
        .split(/[:;,|\r\n]+/)
        .map(normalizeCondition)
        .filter(Boolean),
    ),
  ];
}
export function normalizeCondition(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export const comparisonMetrics = [
  'quality',
  'asleep',
  'inBed',
  'onset',
  'regularity',
  'snoring',
  'efficiency',
] as const;
export type ComparisonMetric = (typeof comparisonMetrics)[number];
export const groupKeys = ['note', 'city', 'weather', 'weekday'] as const;
export type GroupKey = (typeof groupKeys)[number];
export interface MetricStats {
  count: number;
  measuredCount: number;
  mean: number | null;
  median: number | null;
}
export interface ComparisonGroup extends MetricStats {
  key: string;
  label: string;
  baseline: MetricStats;
  delta: number | null;
  lowSample: boolean;
  filter: SleepFilters;
  inverseFilter: SleepFilters;
}
export interface ComparisonResponse {
  metric: ComparisonMetric;
  groupBy: GroupKey;
  overall: MetricStats;
  groups: ComparisonGroup[];
  cohorts: { a: MetricStats; b: MetricStats; overlap: number; delta: number | null };
}
