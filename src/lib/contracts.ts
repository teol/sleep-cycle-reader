import { z } from 'zod';
import { comparisonMetrics, groupKeys, serializedFiltersSchema } from './filters.js';

export const sortKeys = ['date', 'quality', 'asleep', 'inBed', 'regularity', 'snoring'] as const;
export const dashboardQuerySchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    minQuality: z.coerce.number().min(0).max(100).default(0),
    search: z.string().trim().max(200).default(''),
    conditions: serializedFiltersSchema(),
    sort: z.enum(sortKeys).default('date'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'Start date must not be after end date.',
    path: ['to'],
  });
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export const comparisonQuerySchema = dashboardQuerySchema.safeExtend({
  groupBy: z.enum(groupKeys).default('note'),
  metric: z.enum(comparisonMetrics).default('quality'),
  minNights: z.coerce.number().int().min(1).max(100000).default(1),
  a: serializedFiltersSchema(),
  b: serializedFiltersSchema(),
});
export type ComparisonQuery = z.infer<typeof comparisonQuerySchema>;
export const noteEffectsQuerySchema = dashboardQuerySchema.safeExtend({
  minNights: z.coerce.number().int().min(1).max(100000).default(5),
});
export type NoteEffectsQuery = z.infer<typeof noteEffectsQuerySchema>;
/** Counts for a filter editor: the rules being edited are `draft`, the rest is fixed scope. */
export const optionsQuerySchema = dashboardQuerySchema.safeExtend({
  draft: serializedFiltersSchema(),
});
export type OptionsQuery = z.infer<typeof optionsQuerySchema>;
export type SortKey = (typeof sortKeys)[number];

export interface SleepNight {
  id: string;
  /** Original wall-clock timestamps: the export does not include a time zone. */
  bedtime: string;
  wakeTime: string;
  date: string;
  quality: number;
  inBed: number;
  asleep: number;
  onset: number;
  regularity: number | null;
  didSnore: boolean;
  snoring: number;
  otherSnoring: number | null;
  coughing: number | null;
  steps: number | null;
  temperature: number | null;
  weather: string | null;
  pressure: number | null;
  city: string | null;
  breathing: number | null;
  noise: number | null;
  light: number | null;
  alertness: number | null;
  reactionTime: number | null;
  accuracy: number | null;
  movements: number | null;
  wakeWindowStart: string | null;
  wakeWindowEnd: string | null;
  notes: string;
}

export interface Summary {
  count: number;
  averageQuality: number | null;
  averageAsleep: number | null;
  averageInBed: number | null;
  averageRegularity: number | null;
  averageOnset: number | null;
  averageSnoring: number | null;
  efficiency: number | null;
  goalNights: number;
}
/** What the charts need from every night in scope; the full record is loaded when one is opened. */
export const trendFields = [
  'id',
  'date',
  'bedtime',
  'wakeTime',
  'quality',
  'asleep',
  'inBed',
  'onset',
  'regularity',
  'snoring',
  'coughing',
  'breathing',
  'noise',
  'light',
  'steps',
] as const satisfies ReadonlyArray<keyof SleepNight>;
export type TrendPoint = Pick<SleepNight, (typeof trendFields)[number]>;
export interface WeekdayPoint {
  /** Monday = 0, Sunday = 6. */
  day: number;
  label: string;
  count: number;
  averageAsleep: number | null;
  averageQuality: number | null;
}
export interface DashboardResponse {
  summary: Summary;
  nights: SleepNight[];
  trend: TrendPoint[];
  weekdays: WeekdayPoint[];
  pagination: { page: number; pageSize: number; total: number; pages: number };
  dataset: { count: number; firstDate: string | null; lastDate: string | null };
}
export interface ImportResult {
  inserted: number;
  /** Already stored, or repeated in the same file. */
  skipped: number;
  /** Sessions without a recorded end, which are never stored. */
  unfinished: number;
  total: number;
}
export interface ApiError {
  error: string;
}

export const updateActions = ['check', 'download', 'install'] as const;
export type UpdateAction = (typeof updateActions)[number];
export type UpdateState =
  | { supported: false }
  | {
      supported: true;
      currentVersion: string;
      /** Where the update is installed from: the application itself, or a page in the browser. */
      method: 'application' | 'browser';
      phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing';
      /** Set from the `available` phase on. */
      latestVersion: string | null;
      /** Downloaded percentage, from 0 to 100. */
      progress: number;
      /** Why the last action failed; the phase is then the one it started from. */
      error: string | null;
    };

export const MIN_PASSWORD_LENGTH = 12;
const anyPassword = z.string().min(1).max(1024);
/** Characters as people count them: an emoji or an accented letter is one. */
export const passwordLength = (password: string) => [...password.normalize('NFC')].length;
const newPassword = anyPassword.refine((value) => passwordLength(value) >= MIN_PASSWORD_LENGTH);
export const currentPasswordSchema = z.object({ password: anyPassword }).strict();
export const newPasswordSchema = z.object({ password: newPassword }).strict();
export const changePasswordSchema = z.object({ password: anyPassword, newPassword }).strict();
/** Only the desktop application can encrypt its database. */
export type ProtectionState =
  { supported: false } | { supported: true; encrypted: boolean; locked: boolean };
