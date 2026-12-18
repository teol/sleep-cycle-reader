import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppOptions } from '../server/app.js';
import { environmentSchema, resolveStartupCsvPath } from '../server/config.js';
import { MAX_CSV_BYTES } from '../server/import.js';
import { openDatabase } from '../server/database.js';
import type { DashboardResponse, SleepNight } from '../src/lib/contracts.js';
import { csv, multipartBody, type SyntheticRow } from './fixtures/synthetic.js';

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function app(options: AppOptions = {}) {
  const instance = await createApp({ databasePath: ':memory:', ...options });
  cleanup.push(() => instance.close());
  return instance;
}
function directory() {
  const path = mkdtempSync(join(tmpdir(), 'sleep-api-test-'));
  cleanup.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
async function load(instance: Awaited<ReturnType<typeof createApp>>, rows: SyntheticRow[] = [{}]) {
  const response = await instance.inject({
    method: 'POST',
    url: '/api/import',
    ...multipartBody([{ content: csv(rows) }]),
  });
  expect(response.statusCode, response.body).toBe(200);
  return response;
}
async function dashboard(instance: Awaited<ReturnType<typeof createApp>>, query = '') {
  const response = await instance.inject(`/api/dashboard${query}`);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<DashboardResponse>();
}
const rows: SyntheticRow[] = [
  {
    'Went to bed': '2024-01-06 22:00:00',
    'Woke up': '2024-01-07 07:00:00',
    'Sleep Quality': '60%',
    'Time in bed (seconds)': '36000',
    'Time asleep (seconds)': '18000',
    Regularity: '—',
    City: 'Quiet City',
    Notes: 'Plain note',
  },
  {
    Notes: 'Read 100%_done\\today',
    City: 'École',
    'Time in bed (seconds)': '30000',
    'Time asleep (seconds)': '28800',
  },
  {
    'Went to bed': '2024-01-08 22:00:00',
    'Woke up': '2024-01-09 07:00:00',
    'Sleep Quality': '90%',
    'Time in bed (seconds)': '36000',
    'Time asleep (seconds)': '32400',
    Regularity: '70%',
    Notes: 'READING before sleep',
    City: 'Bright City',
  },
];

describe('dashboard API', () => {
  it('starts empty without implicit CSV imports; health and API responses are not cached', async () => {
    const instance = await app();
    const response = await instance.inject('/api/health');
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['cache-control']).toBe('no-store');
    const result = await dashboard(instance);
    expect(result.summary).toEqual({
      count: 0,
      averageQuality: null,
      averageAsleep: null,
      averageInBed: null,
      averageRegularity: null,
      averageOnset: null,
      averageSnoring: null,
      efficiency: null,
      goalNights: 0,
    });
    expect(result.nights).toEqual([]);
    expect(result.trend).toEqual([]);
    expect(result.pagination).toEqual({ page: 1, pageSize: 20, total: 0, pages: 1 });
    expect(result.dataset).toEqual({ count: 0, firstDate: null, lastDate: null });
    expect(result.weekdays.map((point) => point.label)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(
      result.weekdays.every((point) => point.count === 0 && point.averageQuality === null),
    ).toBe(true);
  });

  it('aggregates the full filtered set, weighted efficiency, nullable means, goals, and wake weekdays', async () => {
    const instance = await app();
    await load(instance, rows);
    const result = await dashboard(instance, '?pageSize=1&page=2');
    expect(result.nights).toHaveLength(1);
    expect(result.summary).toMatchObject({
      count: 3,
      averageRegularity: 80,
      averageAsleep: 26400,
      averageInBed: 34000,
      goalNights: 2,
    });
    expect(result.summary.averageQuality).toBeCloseTo(230 / 3);
    expect(result.summary.efficiency).toBeCloseTo((79200 / 102000) * 100);
    expect(result.trend.map((point) => point.date)).toEqual([
      '2024-01-07',
      '2024-01-08',
      '2024-01-09',
    ]);
    expect(result.weekdays.map((point) => point.count)).toEqual([1, 1, 0, 0, 0, 0, 1]);
    expect(result.weekdays[0]).toMatchObject({ day: 0, averageAsleep: 28800, averageQuality: 80 });
    expect(result.pagination).toEqual({ page: 2, pageSize: 1, total: 3, pages: 3 });
  });

  it('averages all matching Mondays across pages and leaves empty weekdays unmeasured', async () => {
    const instance = await app();
    await load(instance, [
      ...rows,
      {
        'Went to bed': '2024-01-14 22:00:00',
        'Woke up': '2024-01-15 07:00:00',
        'Sleep Quality': '70%',
        'Time asleep (seconds)': '25200',
      },
    ]);
    const result = await dashboard(instance, '?minQuality=70&pageSize=1');
    expect(result.weekdays[0]).toEqual({
      day: 0,
      label: 'Mon',
      count: 2,
      averageAsleep: 27000,
      averageQuality: 75,
    });
    expect(result.weekdays[6]).toMatchObject({
      count: 0,
      averageAsleep: null,
      averageQuality: null,
    });
  });

  it('applies inclusive dates/min quality/search, clamps pages, and keeps the dataset range global', async () => {
    const instance = await app();
    await load(instance, rows);
    const result = await dashboard(
      instance,
      '?from=2024-01-08&to=2024-01-09&minQuality=80&search=reading&page=999&pageSize=1',
    );
    expect(result.summary.count).toBe(1);
    expect(result.nights[0]!.date).toBe('2024-01-09');
    expect(result.trend).toHaveLength(1);
    expect(result.weekdays[1]!.count).toBe(1);
    expect(result.pagination).toEqual({ page: 1, pageSize: 1, total: 1, pages: 1 });
    expect(result.dataset).toEqual({ count: 3, firstDate: '2024-01-07', lastDate: '2024-01-09' });
    expect((await dashboard(instance, '?from=2024-01-08&to=2024-01-08')).summary.count).toBe(1);
    expect((await dashboard(instance, '?search=does-not-exist&page=25')).pagination.page).toBe(1);
  });

  it.each(['100%', '%_', '_done', '\\today', 'éCOLE', 'QUIET CITY'])(
    'treats case-insensitive search %s literally',
    async (search) => {
      const instance = await app();
      await load(instance, rows);
      const result = await dashboard(instance, `?search=${encodeURIComponent(search)}`);
      expect(result.summary.count).toBe(1);
    },
  );

  it('does not interpret SQL syntax or wildcard characters as query code', async () => {
    const instance = await app();
    await load(instance, rows);
    expect(
      (await dashboard(instance, `?search=${encodeURIComponent("' OR 1=1 --")}`)).summary.count,
    ).toBe(0);
    expect((await dashboard(instance, '?search=_')).summary.count).toBe(1);
  });

  it.each(['date', 'quality', 'asleep', 'inBed', 'regularity', 'snoring'])(
    'supports safe %s sorting in both directions with stable ID ties',
    async (sort) => {
      const instance = await app();
      await load(instance, rows);
      const property = {
        date: 'wakeTime',
        quality: 'quality',
        asleep: 'asleep',
        inBed: 'inBed',
        regularity: 'regularity',
        snoring: 'snoring',
      }[sort] as keyof SleepNight;
      for (const order of ['asc', 'desc']) {
        const result = await dashboard(instance, `?sort=${sort}&order=${order}`);
        const expected = [...result.nights].sort((a, b) => {
          const left = a[property];
          const right = b[property];
          // Missing values stay last in both directions.
          if (left !== right && (left === null || right === null)) return left === null ? 1 : -1;
          const comparison = left === right ? 0 : left! < right! ? -1 : 1;
          return (order === 'asc' ? comparison : -comparison) || a.id.localeCompare(b.id);
        });
        expect(result.nights.map((night) => night.id)).toEqual(expected.map((night) => night.id));
        if (sort === 'regularity') expect(result.nights.at(-1)!.regularity).toBeNull();
      }
    },
  );

  it.each([
    '?from=2024-02-30',
    '?from=2024-02-01&to=2024-01-01',
    '?minQuality=101',
    '?page=0',
    '?pageSize=101',
    '?sort=id;DROP%20TABLE',
    '?order=sideways',
    '?minQuality=NaN',
    '?page=1.5',
    '?search=' + 'x'.repeat(201),
  ])('rejects invalid query %s', async (query) => {
    const instance = await app();
    const response = await instance.inject(`/api/dashboard${query}`);
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('Invalid dashboard query');
  });

  it('retrieves an individual night and returns JSON 404 for missing API routes', async () => {
    const instance = await app();
    await load(instance);
    const night = (await dashboard(instance)).nights[0]!;
    expect((await instance.inject(`/api/nights/${night.id}`)).json()).toEqual(night);
    for (const url of ['/api/nights/missing', '/api/unknown', '/%61pi/unknown', '/api']) {
      const response = await instance.inject(url);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toHaveProperty('error');
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });

  it('uses wake dates without timezone conversion on DST boundary nights', async () => {
    const instance = await app();
    await load(instance, [
      {
        'Went to bed': '2024-03-30 23:00:00',
        'Woke up': '2024-03-31 08:00:00',
        'Time in bed (seconds)': '28800',
      },
    ]);
    const result = await dashboard(instance, '?from=2024-03-31&to=2024-03-31');
    expect(result.nights[0]).toMatchObject({
      bedtime: '2024-03-30 23:00:00',
      wakeTime: '2024-03-31 08:00:00',
      inBed: 28800,
    });
    expect(result.weekdays[6]!.count).toBe(1);
  });

  it('returns null efficiency when the filtered in-bed total is zero', async () => {
    const instance = await app();
    await load(instance, [{ 'Time in bed (seconds)': '0', 'Time asleep (seconds)': '0' }]);
    expect((await dashboard(instance)).summary.efficiency).toBeNull();
  });
});

describe('uploads, browser protections, config and lifecycle', () => {
  it('imports one multipart file, skips duplicate imports and rejects a malformed batch atomically', async () => {
    const instance = await app();
    expect((await load(instance)).json()).toEqual({
      inserted: 1,
      skipped: 0,
      unfinished: 0,
      total: 1,
    });
    expect((await load(instance)).json()).toEqual({
      inserted: 0,
      skipped: 1,
      unfinished: 0,
      total: 1,
    });
    const response = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([{ content: csv([rows[2]!, { 'Sleep Quality': 'bad private value' }]) }]),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('Row 3');
    expect(response.body).not.toContain('private value');
    expect((await dashboard(instance)).summary.count).toBe(1);
  });

  it('requires multipart and exactly one file with no other fields before any insert', async () => {
    const instance = await app();
    const raw = await instance.inject({
      method: 'POST',
      url: '/api/import',
      headers: { 'x-requested-with': 'sleep-cycle-reader', 'content-type': 'text/csv' },
      payload: csv(),
    });
    expect(raw.statusCode).toBe(415);
    const empty = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([]),
    });
    expect(empty.statusCode).toBe(400);
    const double = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([{ content: csv() }, { content: csv() }]),
    });
    expect(double.statusCode).toBe(400);
    const field = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([{ content: csv() }], [{ name: 'extra', value: 'invalid' }]),
    });
    expect(field.statusCode).toBe(400);
    expect((await dashboard(instance)).summary.count).toBe(0);
  });

  it('keeps internal errors and private query/CSV content out of responses and logs', async () => {
    const root = directory();
    const databasePath = join(root, 'test.sqlite');
    const logs: string[] = [];
    const instance = await app({
      databasePath,
      logger: {
        level: 'info',
        stream: {
          write(message: string) {
            logs.push(message);
          },
        },
      },
    });
    const { sqlite } = openDatabase(databasePath);
    cleanup.push(() => {
      sqlite.close();
    });
    sqlite.exec(
      "CREATE TRIGGER synthetic_failure BEFORE INSERT ON sleep_nights BEGIN SELECT RAISE(ABORT, 'private database detail'); END",
    );
    const response = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([
        { content: csv([{ Notes: 'private note' }]), filename: 'private-filename.csv' },
      ]),
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: 'An internal error occurred.' });
    expect((await dashboard(instance, '?search=private-search')).summary.count).toBe(0);
    expect(logs.join('')).not.toContain('private');
    expect(logs.join('')).not.toContain(databasePath);
  });

  it('enforces the 16 MiB upload cap and 64 KiB CSV record cap', async () => {
    const instance = await app();
    const large = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([{ content: Buffer.alloc(MAX_CSV_BYTES + 1, 120) }]),
    });
    expect(large.statusCode, large.body).toBe(413);
    const record = await instance.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([{ content: csv([{ Notes: 'x'.repeat(65537) }]) }]),
    });
    expect(record.statusCode).toBe(400);
    expect(record.json().error).toContain('64 KiB');
    expect((await dashboard(instance)).summary.count).toBe(0);
  });

  it.each([
    'evil.example:3210',
    'localhost.evil.example:3210',
    '127.0.0.1.evil.example',
    '0.0.0.0:3210',
    '192.168.1.2:3210',
    'localhost@evil.example',
    'localhost:99999',
    '127.1:3210',
  ])('rejects non-loopback or invalid Host %s', async (host) => {
    const instance = await app();
    const response = await instance.inject({ url: '/api/health', headers: { host } });
    expect(response.statusCode).toBe(403);
  });

  it.each([
    'https://evil.example',
    'http://localhost.evil.example:3210',
    'http://localhost:9999',
    'http://127.0.0.1:80',
    'null',
    'http://localhost:3210/path',
    'http://user@localhost:3210',
  ])('rejects untrusted Origin %s even on read endpoints', async (origin) => {
    const instance = await app();
    const response = await instance.inject({ url: '/api/dashboard', headers: { origin } });
    expect(response.statusCode).toBe(403);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each(['http://localhost:3210', 'http://127.0.0.1:5173', 'http://[::1]:3210'])(
    'accepts loopback Origin %s without enabling CORS',
    async (origin) => {
      const instance = await app();
      const response = await instance.inject({
        url: '/api/health',
        headers: { origin, host: '[::1]:3210' },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    },
  );

  it('honors the configured app port but rejects the unused default port', async () => {
    const instance = await app({ appPort: 4321 });
    expect(
      (await instance.inject({ url: '/api/health', headers: { origin: 'http://localhost:4321' } }))
        .statusCode,
    ).toBe(200);
    expect(
      (await instance.inject({ url: '/api/health', headers: { origin: 'http://localhost:3210' } }))
        .statusCode,
    ).toBe(403);
  });

  it.each(['/api/import', '/api/%69mport', '/%61pi/import'])(
    'requires the exact CSRF custom header for %s regardless of content type',
    async (url) => {
      const instance = await app();
      const upload = multipartBody([{ content: csv() }]);
      for (const value of [undefined, 'XMLHttpRequest', 'Sleep-Cycle-Reader']) {
        const headers: Record<string, string> = { 'content-type': upload.headers['content-type'] };
        if (value !== undefined) headers['x-requested-with'] = value;
        const response = await instance.inject({
          method: 'POST',
          url,
          payload: upload.payload,
          headers,
        });
        expect(response.statusCode).toBe(403);
      }
      expect((await dashboard(instance)).summary.count).toBe(0);
    },
  );

  it('validates app options and environment without permitting LAN binds', async () => {
    for (const options of [
      { databasePath: '' },
      { csvPath: '' },
      { databasePath: 'bad\0path' },
      { appPort: 0 },
      { unknown: true },
      { logger: 'yes' },
    ]) {
      await expect(createApp(options as AppOptions)).rejects.toThrow('Invalid configuration');
    }
    for (const env of [
      { HOST: '0.0.0.0' },
      { HOST: '192.168.1.2' },
      { PORT: 'abc' },
      { PORT: '65536' },
      { PORT: '' },
      { DATABASE_PATH: '' },
      { SLEEP_CSV_PATH: '   ' },
      { SLEEP_CSV_PATH: 'bad\0path' },
    ])
      expect(environmentSchema.safeParse(env).success).toBe(false);
    expect(environmentSchema.parse({})).toMatchObject({
      PORT: 3210,
      DATABASE_PATH: fileURLToPath(new URL('../data/sleep.sqlite', import.meta.url)),
    });
    expect(environmentSchema.parse({ HOST: '::1', PORT: '4321' }).PORT).toBe(4321);
  });

  it('finds migrations and default paths regardless of the working directory', async () => {
    const root = directory();
    const previous = process.cwd();
    cleanup.push(() => process.chdir(previous));
    process.chdir(root);
    const instance = await app();
    expect((await dashboard(instance)).summary.count).toBe(0);
    // Explicit relative paths still follow the working directory.
    await app({ databasePath: 'explicit.sqlite' });
    expect(existsSync(join(root, 'explicit.sqlite'))).toBe(true);
  });

  it('preserves unset, empty, and explicit startup CSV environment values', () => {
    expect(environmentSchema.parse({}).SLEEP_CSV_PATH).toBeUndefined();
    expect(environmentSchema.parse({ SLEEP_CSV_PATH: '' }).SLEEP_CSV_PATH).toBe('');
    expect(environmentSchema.parse({ SLEEP_CSV_PATH: ' synthetic.csv ' }).SLEEP_CSV_PATH).toBe(
      'synthetic.csv',
    );
  });

  it.each([
    { configured: undefined, defaultExists: true, expected: 'default' },
    { configured: undefined, defaultExists: false, expected: undefined },
    { configured: '', defaultExists: true, expected: undefined },
    { configured: '', defaultExists: false, expected: undefined },
    { configured: 'explicit', defaultExists: true, expected: 'explicit' },
    { configured: 'explicit', defaultExists: false, expected: 'explicit' },
  ])(
    'resolves startup import for $configured with defaultExists=$defaultExists',
    async ({ configured, defaultExists, expected }) => {
      const root = directory();
      const defaultPath = join(root, 'default.csv');
      const explicitPath = join(root, 'explicit.csv');
      if (defaultExists) writeFileSync(defaultPath, csv([{ Notes: 'default' }]));
      writeFileSync(explicitPath, csv([{ Notes: 'explicit' }]));
      const config = environmentSchema.parse({
        SLEEP_CSV_PATH: configured === 'explicit' ? explicitPath : configured,
      });
      const csvPath = resolveStartupCsvPath(config.SLEEP_CSV_PATH, defaultPath);
      expect(csvPath).toBe(
        expected === 'default' ? defaultPath : expected === 'explicit' ? explicitPath : undefined,
      );
      const instance = await app({ csvPath });
      const result = await dashboard(instance);
      expect(result.summary.count).toBe(expected ? 1 : 0);
      if (expected) expect(result.nights[0]!.notes).toBe(expected);
    },
  );

  it('does not fall back to the default when an explicit startup CSV is missing', async () => {
    const root = directory();
    const defaultPath = join(root, 'default.csv');
    const missingPath = join(root, 'missing.csv');
    writeFileSync(defaultPath, csv());
    const config = environmentSchema.parse({ SLEEP_CSV_PATH: missingPath });
    const csvPath = resolveStartupCsvPath(config.SLEEP_CSV_PATH, defaultPath);
    expect(csvPath).toBe(missingPath);
    await expect(createApp({ databasePath: ':memory:', csvPath })).rejects.toThrow();
  });

  it('serves production files and SPA fallback without returning HTML for unknown API routes', async () => {
    const staticDir = directory();
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Synthetic app</title>');
    writeFileSync(join(staticDir, 'style.css'), 'body { color: black }');
    const instance = await app({ staticDir });
    const index = await instance.inject('/deep/link');
    expect(index.statusCode).toBe(200);
    expect(index.body).toContain('Synthetic app');
    expect(index.headers['content-security-policy']).toContain("default-src 'self'");
    expect((await instance.inject('/style.css')).headers['content-type']).toContain('text/css');
    const unknown = await instance.inject('/api/not-a-route');
    expect(unknown.statusCode).toBe(404);
    expect(unknown.headers['content-type']).toContain('application/json');
    expect(unknown.headers['cache-control']).toBe('no-store');
    expect((await instance.inject({ method: 'POST', url: '/not-an-api' })).statusCode).toBe(404);
  });

  it('imports only an explicit startup CSV, closes the DB, and persists between app instances', async () => {
    const root = directory();
    const path = join(root, 'test.sqlite');
    const csvPath = join(root, 'synthetic.csv');
    writeFileSync(csvPath, csv());
    const first = await app({ databasePath: path, csvPath });
    expect((await dashboard(first)).summary.count).toBe(1);
    await first.close();
    const second = await app({ databasePath: path });
    expect((await dashboard(second)).summary.count).toBe(1);
    const third = await app({ databasePath: join(root, 'separate.sqlite') });
    expect((await dashboard(third)).summary.count).toBe(0);
  });

  it('cleans up after startup import failure so the database can be reopened', async () => {
    const root = directory();
    const databasePath = join(root, 'test.sqlite');
    const csvPath = join(root, 'bad.csv');
    writeFileSync(csvPath, 'not a valid header');
    await expect(createApp({ databasePath, csvPath })).rejects.toThrow('required columns');
    const instance = await app({ databasePath });
    expect((await dashboard(instance)).summary.count).toBe(0);
  });
});
