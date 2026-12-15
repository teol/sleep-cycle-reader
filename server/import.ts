import { createHash } from 'node:crypto';
import { statSync, readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import type { ImportResult, SleepNight } from '../src/lib/contracts.js';
import type { SleepDatabase } from './database.js';
import { nights } from './schema.js';
import { MAX_CSV_BYTES } from '../src/lib/limits.js';

export { MAX_CSV_BYTES };
export const CSV_COLUMNS = [
  'Went to bed',
  'Woke up',
  'Sleep Quality',
  'Time in bed (seconds)',
  'Time asleep (seconds)',
  'Asleep after (seconds)',
  'Regularity',
  'Did snore',
  'Snore time (seconds)',
  'Not my snoring (seconds)',
  'Coughing (per hour)',
  'Steps',
  'Weather temperature (°C)',
  'Weather type',
  'Air Pressure (Pa)',
  'City',
  'Breathing disruptions (per hour)',
  'Ambient noise (dB)',
  'Ambient light (lux)',
  'Alertness score',
  'Alertness reaction time (seconds)',
  'Alertness accuracy',
  'Movements per hour',
  'Wake up window start',
  'Wake up window stop',
  'Notes',
] as const;
type Column = (typeof CSV_COLUMNS)[number];

/**
 * Columns Sleep Cycle omits from exports when the feature was never used (e.g. no alertness test
 * ever taken). An absent optional column reads as empty on every row, so its values become null.
 */
export const OPTIONAL_CSV_COLUMNS: ReadonlySet<Column> = new Set([
  'Alertness score',
  'Alertness reaction time (seconds)',
  'Alertness accuracy',
]);
export const REQUIRED_CSV_COLUMNS = CSV_COLUMNS.filter(
  (column) => !OPTIONAL_CSV_COLUMNS.has(column),
);

export class ImportError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

function invalid(row: number, column: Column, expectation: string): never {
  throw new ImportError(`Row ${row}, column "${column}": ${expectation}.`);
}

// Validate wall-clock components without Date parsing, timezone conversion, or DST normalization.
function timestamp(value: string, row: number, column: Column, shortYear = false): string {
  if (shortYear && /^\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) value = `20${value}`;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return invalid(row, column, 'expected YYYY-MM-DD HH:mm:ss');
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > (days[month - 1] ?? 0) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return invalid(row, column, 'expected a real Gregorian date and time');
  }
  return value;
}

export function parseSleepCsv(input: Buffer | string): SleepNight[] {
  if (Buffer.byteLength(input) > MAX_CSV_BYTES)
    throw new ImportError('CSV exceeds the 16 MiB limit.', 413);
  let records: string[][];
  try {
    records = parse(input, {
      delimiter: ';',
      bom: true,
      skip_empty_lines: true,
      max_record_size: 64 * 1024,
    });
  } catch (error) {
    // csv-parse errors can include raw records: never forward their messages.
    const details = error as { lines?: number; code?: string };
    const location = details.lines ? ` near line ${details.lines}` : '';
    throw new ImportError(
      `Malformed CSV${location}: check quoting, column counts, and the 64 KiB record limit.`,
    );
  }
  const header = records.shift()?.map((value) => value.trim());
  if (!header)
    throw new ImportError(
      `CSV is empty; a header with all ${REQUIRED_CSV_COLUMNS.length} required columns is required.`,
    );
  if (new Set(header).size !== header.length)
    throw new ImportError('CSV header contains duplicate column names.');
  const missing = REQUIRED_CSV_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length)
    throw new ImportError(`CSV is missing required columns: ${missing.join(', ')}.`);
  const positions = Object.fromEntries(
    CSV_COLUMNS.map((column) => [column, header.indexOf(column)]),
  ) as Record<Column, number>;
  return records.map((record, index) => {
    const row = index + 2;
    if (record.length !== header.length)
      throw new ImportError(`Row ${row}: column count does not match the header.`);
    // An absent optional column (position -1) reads as an empty value.
    const raw = (column: Column) => (positions[column] < 0 ? '' : record[positions[column]]!);
    const value = (column: Column) => raw(column).trim();
    const optional = (column: Column) => {
      const v = value(column);
      return v === '' || v === '—' ? null : v;
    };
    const number = (
      column: Column,
      min: number,
      max: number,
      nullable = false,
      percentage = false,
    ): number | null => {
      let v = optional(column);
      if (v === null) {
        if (nullable) return null;
        return invalid(row, column, 'a numeric value is required');
      }
      if (percentage && v.endsWith('%')) v = v.slice(0, -1).trim();
      if (!/^-?\d+(?:\.\d+)?$/.test(v))
        return invalid(row, column, 'expected a finite decimal number');
      const result = Number(v);
      if (!Number.isFinite(result) || result < min || result > max)
        return invalid(row, column, `expected a number between ${min} and ${max}`);
      return result;
    };
    const requiredNumber = (column: Column, min: number, max: number, percentage = false) =>
      number(column, min, max, false, percentage)!;
    const optionalTimestamp = (column: Column) => {
      const v = optional(column);
      return v === null ? null : timestamp(v, row, column, true);
    };
    const bedtime = timestamp(value('Went to bed'), row, 'Went to bed');
    const wakeTime = timestamp(value('Woke up'), row, 'Woke up');
    const snore = value('Did snore');
    if (snore !== 'true' && snore !== 'false') invalid(row, 'Did snore', 'expected true or false');
    const steps = number('Steps', 0, 1_000_000, true);
    if (steps !== null && !Number.isInteger(steps))
      invalid(row, 'Steps', 'expected a whole number');
    const inBed = requiredNumber('Time in bed (seconds)', 0, 7 * 86400);
    const asleep = requiredNumber('Time asleep (seconds)', 0, 7 * 86400);
    if (asleep > inBed)
      invalid(row, 'Time asleep (seconds)', 'expected no more than "Time in bed (seconds)"');
    // Timestamp order is deliberately not checked: wall clocks can go backwards across DST or
    // travel, and unfinished sessions carry a placeholder wake time. Durations are authoritative.
    return {
      id: createHash('sha256').update(`${bedtime}\n${wakeTime}`).digest('hex'),
      bedtime,
      wakeTime,
      date: wakeTime.slice(0, 10),
      quality: requiredNumber('Sleep Quality', 0, 100, true),
      inBed,
      asleep,
      onset: requiredNumber('Asleep after (seconds)', 0, 7 * 86400),
      regularity: number('Regularity', 0, 100, true, true),
      didSnore: snore === 'true',
      snoring: requiredNumber('Snore time (seconds)', 0, 7 * 86400),
      otherSnoring: number('Not my snoring (seconds)', 0, 7 * 86400, true),
      coughing: number('Coughing (per hour)', 0, 100_000, true),
      steps,
      temperature: number('Weather temperature (°C)', -100, 100, true),
      weather: optional('Weather type'),
      pressure: number('Air Pressure (Pa)', 0, 200_000, true),
      city: optional('City'),
      breathing: number('Breathing disruptions (per hour)', 0, 100_000, true),
      noise: number('Ambient noise (dB)', 0, 250, true),
      light: number('Ambient light (lux)', 0, 1_000_000, true),
      alertness: number('Alertness score', 0, 100, true),
      reactionTime: number('Alertness reaction time (seconds)', 0, 3600, true),
      accuracy: number('Alertness accuracy', 0, 100, true, true),
      movements: number('Movements per hour', 0, 100_000, true),
      wakeWindowStart: optionalTimestamp('Wake up window start'),
      wakeWindowEnd: optionalTimestamp('Wake up window stop'),
      notes: optional('Notes') === null ? '' : raw('Notes'),
    } satisfies SleepNight;
  });
}

/** A session that never ended: no time in bed and a placeholder wake time before its bedtime. */
function isUnfinished(night: SleepNight): boolean {
  return night.inBed === 0 && night.wakeTime <= night.bedtime;
}

export function importSleepCsv(db: SleepDatabase, input: Buffer | string): ImportResult {
  const parsed = parseSleepCsv(input);
  const finished = parsed.filter((night) => !isUnfinished(night));
  return db.transaction((tx) => {
    let inserted = 0;
    for (const night of finished)
      inserted += tx
        .insert(nights)
        .values(night)
        .onConflictDoNothing({ target: nights.id })
        .run().changes;
    return {
      inserted,
      skipped: finished.length - inserted,
      unfinished: parsed.length - finished.length,
      total: parsed.length,
    };
  });
}

export function importSleepFile(db: SleepDatabase, path: string): ImportResult {
  if (statSync(path).size > MAX_CSV_BYTES)
    throw new ImportError('CSV exceeds the 16 MiB limit.', 413);
  return importSleepCsv(db, readFileSync(path));
}
