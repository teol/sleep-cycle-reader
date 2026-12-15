import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../server/database.js';
import {
  CSV_COLUMNS,
  ImportError,
  importSleepCsv,
  importSleepFile,
  MAX_CSV_BYTES,
  parseSleepCsv,
} from '../server/import.js';
import { nights } from '../server/schema.js';
import { baseline, csv, type SyntheticRow } from './fixtures/synthetic.js';

const unfinished: SyntheticRow = {
  'Woke up': '1970-01-01 00:00:00',
  'Time in bed (seconds)': '0',
  'Time asleep (seconds)': '0',
};

const resources: Array<() => void> = [];
afterEach(() => {
  for (const close of resources.splice(0).reverse()) close();
});
function database() {
  const result = openDatabase(':memory:');
  resources.push(() => result.sqlite.close());
  return result;
}

describe('Sleep Cycle CSV parser', () => {
  it('preserves all 26 fields, BOM, quoted semicolons, quotes, and embedded newlines', () => {
    const notes = 'Synthetic; "quoted" note\nsecond line';
    const [night] = parseSleepCsv(csv([{ Notes: notes }], { bom: true }));
    expect(night).toEqual({
      id: expect.stringMatching(/^[a-f0-9]{64}$/),
      bedtime: '2024-01-07 22:00:00',
      wakeTime: '2024-01-08 07:00:00',
      date: '2024-01-08',
      quality: 80,
      inBed: 32400,
      asleep: 28800,
      onset: 600,
      regularity: 90,
      didSnore: true,
      snoring: 120,
      otherSnoring: 30,
      coughing: 1.5,
      steps: 4000,
      temperature: -4,
      weather: 'Cloudy',
      pressure: 101000,
      city: 'Testville',
      breathing: 2.5,
      noise: 30,
      light: 4,
      alertness: 75,
      reactionTime: 0.3,
      accuracy: 95,
      movements: 12,
      wakeWindowStart: '2024-01-08 06:30:00',
      wakeWindowEnd: '2024-01-08 07:00:00',
      notes,
    });
  });

  it('accepts reordered columns and extra columns, without dropping mappings', () => {
    const columns = ['Extra', ...[...CSV_COLUMNS].reverse()];
    expect(parseSleepCsv(csv([{}], { columns }))).toEqual(parseSleepCsv(csv()));
  });

  it('accepts exports without the alertness columns, reading them as null', () => {
    const columns = CSV_COLUMNS.filter((column) => !column.startsWith('Alertness'));
    const [night] = parseSleepCsv(csv([{}], { columns }));
    expect(night).toEqual({
      ...parseSleepCsv(csv())[0],
      alertness: null,
      reactionTime: null,
      accuracy: null,
    });
  });

  it('still rejects a header missing a required column, naming only required columns', () => {
    const columns = CSV_COLUMNS.filter(
      (column) => column !== 'Steps' && !column.startsWith('Alertness'),
    );
    expect(() => parseSleepCsv(csv([{}], { columns }))).toThrow(
      'CSV is missing required columns: Steps.',
    );
  });

  it('represents absent optional fields as null and absent notes as an empty string', () => {
    const emptyColumns = [
      'Regularity',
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
    const overrides = Object.fromEntries(
      emptyColumns.map((column, index) => [column, index % 2 ? '' : '—']),
    );
    const [night] = parseSleepCsv(csv([overrides]));
    for (const key of [
      'regularity',
      'otherSnoring',
      'coughing',
      'steps',
      'temperature',
      'weather',
      'pressure',
      'city',
      'breathing',
      'noise',
      'light',
      'alertness',
      'reactionTime',
      'accuracy',
      'movements',
      'wakeWindowStart',
      'wakeWindowEnd',
    ] as const)
      expect(night![key]).toBeNull();
    expect(night!.notes).toBe('');
  });

  it.each([
    ['Sleep Quality', '101%'],
    ['Regularity', '-1%'],
    ['Alertness accuracy', '101%'],
    ['Time asleep (seconds)', '-1'],
    ['Time in bed (seconds)', '999999999'],
    ['Asleep after (seconds)', 'Infinity'],
    ['Steps', '1.5'],
    ['Steps', '0x10'],
    ['Ambient noise (dB)', '-1'],
    ['Weather temperature (°C)', '101'],
    ['Did snore', '1'],
    ['Did snore', 'True'],
    ['Did snore', 'yes'],
    ['Sleep Quality', ''],
    ['Went to bed', '2023-02-29 22:00:00'],
    ['Went to bed', '1900-02-29 22:00:00'],
    ['Woke up', '2024-04-31 07:00:00'],
    ['Woke up', '2024-01-08 24:00:00'],
    ['Woke up', '2024-01-08 07:60:00'],
    ['Woke up', '2024-01-08 07:00:60'],
    ['Woke up', '0000-01-01 07:00:00'],
    ['Woke up', '24-01-08 07:00:00'],
    ['Woke up', '2024-01-08T07:00:00Z'],
    ['Wake up window start', '24-02-30 06:00:00'],
  ])(
    'rejects invalid %s with an actionable row and column, without echoing data',
    (column, value) => {
      expect(() => parseSleepCsv(csv([{ [column]: value }]))).toThrow(`Row 2, column "${column}"`);
    },
  );

  it('rejects more time asleep than in bed, but accepts equal durations', () => {
    const row = { 'Time in bed (seconds)': '28800' };
    expect(() => parseSleepCsv(csv([{}, { ...row, 'Time asleep (seconds)': '28801' }]))).toThrow(
      'Row 3, column "Time asleep (seconds)": expected no more than "Time in bed (seconds)"',
    );
    expect(parseSleepCsv(csv([{ ...row, 'Time asleep (seconds)': '28800' }]))).toHaveLength(1);
  });

  it('keeps wall-clock order anomalies, which exports legitimately contain', () => {
    // The clock goes back one hour during this nap and its wake window.
    const autumnNap = {
      'Went to bed': '2024-10-27 02:50:00',
      'Woke up': '2024-10-27 02:20:00',
      'Time in bed (seconds)': '1800',
      'Time asleep (seconds)': '1500',
      'Wake up window start': '24-10-27 02:55:00',
      'Wake up window stop': '24-10-27 02:20:00',
    };
    expect(parseSleepCsv(csv([unfinished, autumnNap]))).toMatchObject([
      { inBed: 0, asleep: 0 },
      { inBed: 1800, asleep: 1500 },
    ]);
  });

  it('validates Gregorian leap years and preserves authoritative DST durations', () => {
    const [leap] = parseSleepCsv(
      csv([{ 'Went to bed': '2000-02-29 22:00:00', 'Woke up': '2000-03-01 07:00:00' }]),
    );
    expect(leap!.bedtime).toBe('2000-02-29 22:00:00');
    const row = {
      'Went to bed': '2024-03-30 23:00:00',
      'Woke up': '2024-03-31 08:00:00',
      'Time in bed (seconds)': '28800',
      'Time asleep (seconds)': '27000',
    };
    const prior = process.env.TZ;
    try {
      process.env.TZ = 'Pacific/Honolulu';
      const first = parseSleepCsv(csv([row]));
      process.env.TZ = 'Europe/Berlin';
      expect(parseSleepCsv(csv([row]))).toEqual(first);
      expect(first[0]).toMatchObject({ inBed: 28800, asleep: 27000, date: '2024-03-31' });
    } finally {
      if (prior === undefined) delete process.env.TZ;
      else process.env.TZ = prior;
    }
  });

  it('requires all named columns, rejects duplicate headers and malformed CSV', () => {
    expect(() => parseSleepCsv('')).toThrow('CSV is empty');
    expect(() => parseSleepCsv(csv([{}], { columns: CSV_COLUMNS.slice(1) }))).toThrow(
      'Went to bed',
    );
    expect(() => parseSleepCsv(csv([{}], { columns: [...CSV_COLUMNS, 'Notes'] }))).toThrow(
      'duplicate',
    );
    expect(() => parseSleepCsv(csv() + '"unfinished private content')).toThrow('Malformed CSV');
    expect(() => parseSleepCsv(csv() + 'wrong;columns')).toThrow('Malformed CSV');
    expect(() => parseSleepCsv(csv([{ Notes: 'x'.repeat(65537) }]))).toThrow('64 KiB');
    expect(() => parseSleepCsv(Buffer.alloc(MAX_CSV_BYTES + 1))).toThrow('16 MiB');
  });

  it('reports the correct logical row without exposing content of malformed records', () => {
    try {
      parseSleepCsv(csv([{ Notes: 'private;\nmultiline' }, { 'Sleep Quality': 'private-value' }]));
    } catch (error) {
      expect(error).toBeInstanceOf(ImportError);
      expect((error as Error).message).toContain('Row 3');
      expect((error as Error).message).not.toContain('private');
      return;
    }
    throw new Error('Expected rejection');
  });
});

describe('transactional importer and SQLite migrations', () => {
  it('skips duplicates without overwriting, including duplicates in one file', () => {
    const { db } = database();
    expect(importSleepCsv(db, csv([{}, {}]))).toEqual({
      inserted: 1,
      skipped: 1,
      unfinished: 0,
      total: 2,
    });
    expect(importSleepCsv(db, csv([{ Notes: 'Replacement', 'Sleep Quality': '10%' }]))).toEqual({
      inserted: 0,
      skipped: 1,
      unfinished: 0,
      total: 1,
    });
    expect(db.select().from(nights).all()).toHaveLength(1);
    expect(db.select().from(nights).get()).toMatchObject({ notes: baseline.Notes, quality: 80 });
  });

  it('inserts nothing when any row is invalid, preserving existing records', () => {
    const { db } = database();
    importSleepCsv(db, csv());
    const newRow: SyntheticRow = {
      'Went to bed': '2024-01-08 23:00:00',
      'Woke up': '2024-01-09 07:00:00',
    };
    expect(() => importSleepCsv(db, csv([newRow, { ...newRow, 'Sleep Quality': '200%' }]))).toThrow(
      'Row 3',
    );
    expect(db.select().from(nights).all()).toHaveLength(1);
  });

  it('rolls back the whole transaction on a database insertion error', () => {
    const { db, sqlite } = database();
    sqlite.exec(
      "CREATE TRIGGER synthetic_failure BEFORE INSERT ON sleep_nights WHEN NEW.quality = 13 BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END",
    );
    expect(() =>
      importSleepCsv(
        db,
        csv([
          {},
          {
            'Went to bed': '2024-01-08 23:00:00',
            'Woke up': '2024-01-09 07:00:00',
            'Sleep Quality': '13%',
          },
        ]),
      ),
    ).toThrow();
    expect(db.select().from(nights).all()).toHaveLength(0);
  });

  it('migrates a nested local file, uses WAL and preserves data after close/reopen', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sleep-db-test-'));
    resources.push(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, 'nested', 'test.sqlite');
    const first = openDatabase(path);
    expect(first.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    importSleepCsv(first.db, csv());
    first.sqlite.close();
    const second = openDatabase(path);
    resources.push(() => second.sqlite.close());
    expect(second.db.select().from(nights).all()).toHaveLength(1);
    expect(second.sqlite.prepare('select count(*) as n from __drizzle_migrations').get()).toEqual({
      n: 2,
    });
  });

  it('ignores unfinished sessions and reports them separately from duplicates', () => {
    const { db } = database();
    const zeroLength = {
      'Went to bed': '2024-01-09 22:00:00',
      'Woke up': '2024-01-10 07:00:00',
      'Time in bed (seconds)': '0',
      'Time asleep (seconds)': '0',
    };
    const input = csv([{}, unfinished, zeroLength]);
    expect(importSleepCsv(db, input)).toEqual({
      inserted: 2,
      skipped: 0,
      unfinished: 1,
      total: 3,
    });
    expect(importSleepCsv(db, input)).toEqual({
      inserted: 0,
      skipped: 2,
      unfinished: 1,
      total: 3,
    });
    expect(
      db
        .select()
        .from(nights)
        .all()
        .map((night) => night.date)
        .sort(),
    ).toEqual(['2024-01-08', '2024-01-10']);
  });

  it('removes unfinished sessions stored by earlier versions, and nothing else', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sleep-cleanup-test-'));
    resources.push(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, 'test.sqlite');
    const first = openDatabase(path);
    const autumnNap = {
      'Went to bed': '2024-10-27 02:50:00',
      'Woke up': '2024-10-27 02:20:00',
      'Time in bed (seconds)': '1800',
      'Time asleep (seconds)': '1500',
    };
    const stored = parseSleepCsv(csv([{}, unfinished, autumnNap]));
    first.db.insert(nights).values(stored).run();
    // Return to the state before the cleanup migration.
    first.sqlite.exec(
      'DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)',
    );
    first.sqlite.close();
    const second = openDatabase(path);
    resources.push(() => second.sqlite.close());
    const remaining = second.db.select().from(nights).all();
    expect(remaining.map((night) => night.id).sort()).toEqual(
      [stored[0]!.id, stored[2]!.id].sort(),
    );
  });

  it('supports explicit file imports and enforces file size before parsing', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sleep-csv-test-'));
    resources.push(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, 'synthetic.csv');
    const { db } = database();
    writeFileSync(path, csv());
    expect(importSleepFile(db, path)).toEqual({
      inserted: 1,
      skipped: 0,
      unfinished: 0,
      total: 1,
    });
    writeFileSync(path, Buffer.alloc(MAX_CSV_BYTES + 1));
    expect(() => importSleepFile(db, path)).toThrow('16 MiB');
  });
});
