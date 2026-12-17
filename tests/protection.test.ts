import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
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

// Each password takes about half a second by design, and longer on shared runners.
vi.setConfig({ testTimeout: 90_000 });

const PASSWORD = 'correct horse battery';
const OTHER = 'a different password';
const MARKER = 'Synthetic private note';

const cleanup: Array<() => unknown> = [];
afterEach(async () => {
  vi.restoreAllMocks();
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

describe('encrypted file', () => {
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
