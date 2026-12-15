import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_ORIGIN, createProtocolHandler, isAppUrl } from '../electron/protocol.js';
import { createApp } from '../server/app.js';
import { csv, multipartBody } from './fixtures/synthetic.js';

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function handler() {
  const staticDir = mkdtempSync(join(tmpdir(), 'sleep-protocol-test-'));
  cleanup.push(() => rmSync(staticDir, { recursive: true, force: true }));
  mkdirSync(join(staticDir, '_app'));
  writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Synthetic</title>');
  writeFileSync(join(staticDir, '_app/icon.bin'), Buffer.from([0, 255, 128, 10]));
  const service = await createApp({ databasePath: ':memory:', staticDir });
  cleanup.push(() => service.close());
  return createProtocolHandler(service);
}

function importRequest(headers: Record<string, string> = {}) {
  const { payload, headers: multipart } = multipartBody([{ content: csv() }]);
  return new Request(`${APP_ORIGIN}/api/import`, {
    method: 'POST',
    headers: { ...multipart, ...headers },
    body: new Uint8Array(payload),
  });
}

describe('desktop protocol', () => {
  it('serves the application shell with its security headers', async () => {
    const handle = await handler();
    for (const path of ['/', '/unknown/client/route']) {
      const response = await handle(new Request(`${APP_ORIGIN}${path}`));
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/html');
      expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(await response.text()).toContain('Synthetic');
    }
  });

  it('preserves binary assets', async () => {
    const response = await (await handler())(new Request(`${APP_ORIGIN}/_app/icon.bin`));
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([0, 255, 128, 10]);
  });

  it('imports an upload from the application origin and forwards queries', async () => {
    const handle = await handler();
    const imported = await handle(importRequest({ origin: APP_ORIGIN }));
    expect(imported.status).toBe(200);
    expect(await imported.json()).toMatchObject({ inserted: 1 });

    const all = await handle(new Request(`${APP_ORIGIN}/api/dashboard`));
    expect(all.headers.get('cache-control')).toBe('no-store');
    expect(await all.json()).toMatchObject({ summary: { count: 1 } });
    const none = await handle(new Request(`${APP_ORIGIN}/api/dashboard?search=absent`));
    expect(await none.json()).toMatchObject({ summary: { count: 0 } });
  });

  it('keeps API errors and the upload header requirement', async () => {
    const handle = await handler();
    expect((await handle(new Request(`${APP_ORIGIN}/api/unknown`))).status).toBe(404);
    expect((await handle(importRequest({ 'x-requested-with': 'other' }))).status).toBe(403);
  });

  it('rejects foreign origins and hosts', async () => {
    const handle = await handler();
    for (const origin of ['https://example.com', 'http://localhost:3210', 'null'])
      expect((await handle(importRequest({ origin }))).status).toBe(403);
    expect((await handle(new Request('app://other/api/dashboard'))).status).toBe(403);
    expect(await (await handle(new Request(`${APP_ORIGIN}/api/dashboard`))).json()).toMatchObject({
      dataset: { count: 0 },
    });
  });

  it('recognizes only application URLs', () => {
    expect(isAppUrl(`${APP_ORIGIN}/#journal`)).toBe(true);
    for (const url of ['https://sleep-cycle-reader/', 'app://other/', 'file:///etc/hosts', 'nope'])
      expect(isAppUrl(url)).toBe(false);
  });
});
