import {
  copyFileSync,
  existsSync,
  fstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, type AppOptions } from '../server/app.js';
import { connect, openDatabase, WrongPasswordError } from '../server/database.js';
import { Vault } from '../server/vault.js';
import type { DashboardResponse } from '../src/lib/contracts.js';
import { encryptedDatabase, encryptedPassword } from './fixtures/encrypted.js';
import { csv, multipartBody } from './fixtures/synthetic.js';

/** Disk failures, injected into the file system that the server sees. */
const disk = vi.hoisted(() => ({
  rename: undefined as ((from: string) => void) | undefined,
  fsync: undefined as ((path: string) => void) | undefined,
  opened: new Map<number, string>(),
  synced: [] as string[],
}));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    openSync: (...args: Parameters<typeof fs.openSync>) => {
      const descriptor = fs.openSync(...args);
      disk.opened.set(descriptor, String(args[0]));
      return descriptor;
    },
    fsyncSync: (descriptor: number) => {
      const path = disk.opened.get(descriptor) ?? '';
      disk.fsync?.(path);
      fs.fsyncSync(descriptor);
      disk.synced.push(path);
    },
    renameSync: (from: string, to: string) => {
      disk.rename?.(from);
      fs.renameSync(from, to);
    },
  };
});
const failure = () => Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });

// Each password takes about half a second by design, and longer on shared runners.
vi.setConfig({ testTimeout: 90_000 });

const PASSWORD = 'correct horse battery';
const OTHER = 'a different password';
const MARKER = 'Synthetic private note';

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  disk.rename = disk.fsync = undefined;
  disk.opened.clear();
  disk.synced.length = 0;
  for (const close of cleanup.splice(0).reverse()) await close();
});
function databasePath() {
  const directory = mkdtempSync(join(tmpdir(), 'sleep-protection-test-'));
  cleanup.push(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, path: join(directory, 'sleep.sqlite') };
}
async function desktop(path: string, options: AppOptions = {}) {
  const app = await createApp({ databasePath: path, protection: true, ...options });
  cleanup.push(() => app.close());
  const post = (action: string, payload?: object) =>
    app.inject({
      method: 'POST',
      url: `/api/protection/${action}`,
      headers: { 'x-requested-with': 'sleep-cycle-reader' },
      ...(payload ? { payload } : {}),
    });
  const nights = async () =>
    (await app.inject('/api/dashboard')).json<DashboardResponse>().nights.map(({ notes }) => notes);
  const load = (notes: string, day = '07') =>
    app.inject({
      method: 'POST',
      url: '/api/import',
      ...multipartBody([
        {
          content: csv([
            {
              'Went to bed': `2024-02-${day} 00:00:00`,
              'Woke up': `2024-02-${day} 08:00:00`,
              Notes: notes,
            },
          ]),
        },
      ]),
    });
  const state = async () => (await app.inject('/api/protection')).json();
  return { app, post, nights, load, state };
}
/** Files of the profile that show the note or identify themselves as SQLite. */
const readable = (directory: string) =>
  readdirSync(directory).filter((name) => {
    const content = readFileSync(join(directory, name));
    return content.includes(MARKER) || content.includes('SQLite format 3');
  });

describe('password protection', () => {
  it('encrypts, locks, unlocks, changes the password and decrypts without losing a night', async () => {
    const { directory, path } = databasePath();
    const first = await desktop(path);
    expect(await first.state()).toEqual({ supported: true, encrypted: false, locked: false });
    await first.load(MARKER);
    expect(readable(directory)).not.toEqual([]);

    const enabled = await first.post('enable', { password: PASSWORD });
    expect(enabled.json()).toEqual({ supported: true, encrypted: true, locked: false });
    expect(enabled.body).not.toContain(PASSWORD);
    expect(await first.nights()).toEqual([MARKER]);
    // Still writing: this also covers the write-ahead log.
    await first.load(`${MARKER} again`, '08');
    expect(existsSync(`${path}-wal`)).toBe(true);
    expect(readable(directory)).toEqual([]);
    await first.app.close();
    expect(readdirSync(directory)).toEqual(['sleep.sqlite']);

    const second = await desktop(path);
    expect(await second.state()).toEqual({ supported: true, encrypted: true, locked: true });
    const wrong = await second.post('unlock', { password: OTHER });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toEqual({ error: 'That password is not correct.' });
    expect((await second.post('unlock', { password: PASSWORD })).statusCode).toBe(200);
    expect(await second.nights()).toHaveLength(2);

    expect((await second.post('change', { password: OTHER, newPassword: OTHER })).statusCode).toBe(
      403,
    );
    expect(await second.nights()).toHaveLength(2);
    const changed = await second.post('change', { password: PASSWORD, newPassword: OTHER });
    expect(changed.statusCode).toBe(200);
    await second.post('lock');
    expect((await second.post('unlock', { password: PASSWORD })).statusCode).toBe(403);
    expect((await second.post('unlock', { password: OTHER })).statusCode).toBe(200);

    expect((await second.post('disable', { password: PASSWORD })).statusCode).toBe(403);
    expect((await second.post('disable', { password: OTHER })).json()).toMatchObject({
      encrypted: false,
      locked: false,
    });
    expect(await second.nights()).toHaveLength(2);
    await second.app.close();
    const third = await desktop(path);
    expect(await third.nights()).toHaveLength(2);
  });

  it('refuses every route that could reach sleep data while locked', async () => {
    const { path } = databasePath();
    const routes: { method: string; url: string }[] = [];
    const open = await desktop(path);
    await open.load(MARKER);
    await open.post('enable', { password: PASSWORD });
    await open.post('lock');
    for (const url of [
      '/api/dashboard',
      '/api/options',
      '/api/compare',
      '/api/note-effects',
      '/api/nights/any',
      '/api/dashboard?minQuality=invalid',
      '/%61pi/dashboard',
    ])
      routes.push({ method: 'GET', url });
    for (const { url } of routes) {
      const response = await open.app.inject(url);
      expect(response.statusCode, url).toBe(423);
      expect(response.json()).toEqual({ error: 'Your sleep data is locked.' });
    }
    expect((await open.load(MARKER, '09')).statusCode).toBe(423);
    for (const url of ['/api/health', '/api/updates', '/api/protection'])
      expect((await open.app.inject(url)).statusCode, url).toBe(200);
    expect((await open.app.inject('/api/unknown')).statusCode).toBe(404);
  });

  it('accepts only the actions that apply, with a valid password, from the interface', async () => {
    const { path } = databasePath();
    const { app, post, state } = await desktop(path);
    for (const [action, payload] of [
      ['unlock', { password: PASSWORD }],
      ['lock', undefined],
      ['change', { password: PASSWORD, newPassword: OTHER }],
      ['disable', { password: PASSWORD }],
      ['start-over', undefined],
    ] as const)
      expect((await post(action, payload)).statusCode, action).toBe(409);
    for (const password of ['', 'elevenchars', '🌙'.repeat(11), 'x'.repeat(1025), 12, undefined])
      expect((await post('enable', { password })).statusCode).toBe(400);
    const foreign = await app.inject({
      method: 'POST',
      url: '/api/protection/enable',
      payload: { password: PASSWORD },
    });
    expect(foreign.statusCode).toBe(403);
    expect(await state()).toMatchObject({ encrypted: false });
  });

  it('is not offered by the web server', async () => {
    const { path } = databasePath();
    const web = await desktop(path, { protection: false });
    expect(await web.state()).toEqual({ supported: false });
    expect((await web.post('enable', { password: PASSWORD })).statusCode).toBe(409);
    const memory = await desktop(':memory:');
    expect(await memory.state()).toEqual({ supported: false });
  });

  it('starts again without deleting the encrypted nights', async () => {
    const { directory, path } = databasePath();
    const { post, load, nights } = await desktop(path);
    await load(MARKER);
    await post('enable', { password: PASSWORD });
    expect((await post('start-over')).statusCode).toBe(409);
    await post('lock');
    expect((await post('start-over')).json()).toMatchObject({ encrypted: false, locked: false });
    expect(await nights()).toEqual([]);
    const kept = readdirSync(directory).find((name) => name.startsWith('sleep-locked-'))!;
    const recovered = openDatabase(join(directory, kept), PASSWORD);
    cleanup.push(() => recovered.sqlite.close());
    expect(recovered.sqlite.prepare('SELECT notes FROM sleep_nights').all()).toEqual([
      { notes: MARKER },
    ]);
  });
});

/** The files of an encrypted database whose application stopped before writing its log back. */
async function crashed() {
  const { directory, path } = databasePath();
  const running = await desktop(path);
  await running.load(MARKER);
  await running.post('enable', { password: PASSWORD });
  await running.load(`${MARKER} again`, '08');
  expect(statSync(`${path}-wal`).size).toBeGreaterThan(0);
  const target = databasePath();
  for (const suffix of ['', '-wal', '-shm'])
    copyFileSync(`${path}${suffix}`, `${target.path}${suffix}`);
  await running.app.close();
  rmSync(directory, { recursive: true, force: true });
  return target;
}
/** The nights of a database restored from the files set aside, as the README explains. */
function restored(directory: string, withLog: boolean) {
  const kept = readdirSync(directory).find((name) => /-locked-[\d-]+\.sqlite$/.test(name))!;
  const target = databasePath();
  copyFileSync(join(directory, kept), target.path);
  if (withLog && existsSync(join(directory, `${kept}-wal`)))
    copyFileSync(join(directory, `${kept}-wal`), `${target.path}-wal`);
  const database = openDatabase(target.path, PASSWORD);
  cleanup.push(() => database.sqlite.close());
  return database.sqlite.prepare('SELECT notes FROM sleep_nights ORDER BY notes').all();
}

describe('starting again after a crash or a failure', () => {
  it('keeps the latest nights in the log set aside, which a restore needs', async () => {
    const { directory, path } = await crashed();
    const { post, nights } = await desktop(path);
    expect((await post('start-over')).statusCode).toBe(200);
    expect(await nights()).toEqual([]);
    expect(restored(directory, true)).toEqual([{ notes: MARKER }, { notes: `${MARKER} again` }]);
    expect(restored(directory, false)).toEqual([{ notes: MARKER }]);
  });

  it('finishes setting the files aside when tried again, and never opens what is left', async () => {
    const { directory, path } = await crashed();
    const { post, state, nights } = await desktop(path);
    // The log has moved, the main file not yet.
    disk.rename = (from) => {
      if (from === path) throw failure();
    };
    const failed = await post('start-over');
    expect(failed.statusCode).toBe(500);
    expect(failed.json().error).toContain('Starting again did not finish.');
    expect(await state()).toMatchObject({ encrypted: true, locked: true });
    const refused = await post('unlock', { password: PASSWORD });
    expect(refused.statusCode).toBe(500);
    expect(refused.json().error).toContain('Starting again did not finish.');

    disk.rename = undefined;
    expect((await post('start-over')).json()).toMatchObject({ encrypted: false, locked: false });
    expect(await nights()).toEqual([]);
    expect(readdirSync(directory).filter((name) => name.endsWith('.start-over'))).toEqual([]);
    expect(restored(directory, true)).toHaveLength(2);
  });

  it('finishes setting the files aside when the application starts again', async () => {
    const { directory, path } = await crashed();
    const first = await desktop(path);
    disk.rename = (from) => {
      if (from === path) throw failure();
    };
    expect((await first.post('start-over')).statusCode).toBe(500);
    await first.app.close();
    disk.rename = undefined;
    const second = await desktop(path);
    expect(await second.state()).toMatchObject({ encrypted: false, locked: false });
    expect(await second.nights()).toEqual([]);
    expect(restored(directory, true)).toHaveLength(2);
  });

  it('changes nothing when a power cut brings back the name of a finished move', async () => {
    const { directory, path } = await crashed();
    const first = await desktop(path);
    await first.post('start-over');
    await first.load('Imported after starting again');
    await first.app.close();
    const kept = readdirSync(directory).find((name) => /-locked-[\d-]+\.sqlite$/.test(name))!;
    writeFileSync(`${path}.start-over`, kept);

    const second = await desktop(path);
    expect(await second.state()).toMatchObject({ encrypted: false, locked: false });
    expect(await second.nights()).toEqual(['Imported after starting again']);
    expect(existsSync(`${path}.start-over`)).toBe(false);
    expect(restored(directory, true)).toHaveLength(2);
  });

  it('replaces no file set aside when both versions exist, and stays locked', async () => {
    const { directory, path } = await crashed();
    writeFileSync(`${path}.start-over`, 'sleep-locked-20240101-000000.sqlite');
    const other = join(directory, 'sleep-locked-20240101-000000.sqlite-wal');
    writeFileSync(other, MARKER);
    const before = readdirSync(directory).sort();

    const { post, state } = await desktop(path);
    expect(await state()).toMatchObject({ encrypted: true, locked: true });
    const stopped = await post('start-over');
    expect(stopped.statusCode).toBe(500);
    expect(stopped.json().error).toContain('none was replaced');
    expect((await post('unlock', { password: PASSWORD })).statusCode).toBe(500);
    expect(readdirSync(directory).sort()).toEqual(before);
    expect(readFileSync(other, 'utf8')).toBe(MARKER);
  });

  it('refuses to unlock a database file that has disappeared', async () => {
    const { path } = databasePath();
    const vault = new Vault(path, true);
    vault.rewrite(undefined, PASSWORD);
    vault.close();
    const locked = new Vault(path, true);
    rmSync(path);
    expect(() => locked.unlock(PASSWORD)).toThrow('missing');
    expect(existsSync(path)).toBe(false);
  });
});

describe('encrypted file', () => {
  it('writes the new file and its name to the disk before saying it is encrypted', async () => {
    const { directory, path } = databasePath();
    const { post } = await desktop(path);
    await post('enable', { password: PASSWORD });
    const copy = disk.synced.indexOf(`${path}.new.sqlite`);
    expect(copy).toBeGreaterThanOrEqual(0);
    if (process.platform !== 'win32') expect(disk.synced.indexOf(directory)).toBeGreaterThan(copy);
  });

  it('closes the copy when it cannot be written to the disk', async () => {
    const { directory, path } = databasePath();
    const { post, load, nights, state } = await desktop(path);
    await load(MARKER);
    disk.fsync = (synced) => {
      if (synced.endsWith('.new.sqlite')) throw failure();
    };
    const failed = await post('enable', { password: PASSWORD });
    expect(failed.json().error).toContain('Nothing was changed.');
    const copy = [...disk.opened].find(([, opened]) => opened.endsWith('.new.sqlite'))![0];
    expect(() => fstatSync(copy)).toThrow(expect.objectContaining({ code: 'EBADF' }));
    expect(await state()).toMatchObject({ encrypted: false });
    expect(await nights()).toEqual([MARKER]);
    expect(readdirSync(directory).filter((name) => name.includes('.new.'))).toEqual([]);
  });

  it('keeps temporary tables and sorts in memory, where nothing is written unencrypted', () => {
    const { path } = databasePath();
    const database = connect(path);
    cleanup.push(() => database.close());
    expect(database.pragma('temp_store', { simple: true })).toBe(2);
  });

  it('removes an interrupted rewrite, which may be readable, and keeps the original', async () => {
    const { directory, path } = databasePath();
    const first = await desktop(path);
    await first.load(MARKER);
    await first.app.close();
    copyFileSync(path, `${path}.new.sqlite`);
    writeFileSync(`${path}.new.sqlite-journal`, MARKER);
    const second = await desktop(path);
    expect(readdirSync(directory).filter((name) => name.includes('.new.'))).toEqual([]);
    expect(await second.nights()).toEqual([MARKER]);
  });

  it('changes nothing when another process is using the database', async () => {
    const { directory, path } = databasePath();
    const { post, load, nights, state } = await desktop(path);
    await load(MARKER);
    const other = new Database(path);
    cleanup.push(() => other.close());
    other.prepare('SELECT * FROM sleep_nights').all();
    const refused = await post('enable', { password: PASSWORD });
    expect(refused.statusCode).toBe(500);
    expect(refused.json().error).toContain('Nothing was changed.');
    expect(await state()).toMatchObject({ encrypted: false, locked: false });
    expect(await nights()).toEqual([MARKER]);
    expect(readdirSync(directory).filter((name) => name.includes('.new.'))).toEqual([]);
    other.close();
    expect((await post('enable', { password: PASSWORD })).statusCode).toBe(200);
    expect(await nights()).toEqual([MARKER]);
  });

  it('accepts a password typed as other code points, and quotes or zeros in it', () => {
    const { path } = databasePath();
    const password = "L'été d'Élise; \0 --";
    const vault = new Vault(path, true);
    vault.rewrite(undefined, password);
    vault.lock();
    vault.unlock(password.normalize('NFD'));
    expect(vault.locked).toBe(false);
    vault.lock();
    expect(() => vault.unlock(password.slice(0, 12))).toThrow(WrongPasswordError);
    expect(() => vault.db).toThrow('locked');
  });

  it('detects a modified page', () => {
    const { path } = databasePath();
    const vault = new Vault(path, true);
    vault.rewrite(undefined, PASSWORD);
    vault.close();
    const content = readFileSync(path);
    content[content.length - 100]! ^= 1;
    writeFileSync(path, content);
    const damaged = connect(path, PASSWORD);
    cleanup.push(() => damaged.close());
    expect(() => damaged.pragma('integrity_check')).toThrow(/malformed|corrupt/i);
  });

  it('still opens databases encrypted by the first version', () => {
    const { path } = databasePath();
    writeFileSync(path, Buffer.from(encryptedDatabase, 'base64'));
    const database = connect(path, encryptedPassword);
    cleanup.push(() => database.close());
    expect(database.prepare('SELECT value FROM sample').get()).toEqual({ value: 'Quiet Harbor' });
  });
});
