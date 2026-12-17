import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { browserCsv } from '../fixtures/browser.js';

let userData: string;
test.beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'sleep-electron-test-'));
});
test.afterEach(() => {
  rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function launch() {
  const executablePath = process.env.ELECTRON_APP_PATH;
  // Hosted Linux runners cannot use Chromium's sandbox outside an installed package.
  const args = process.env.CI && process.platform === 'linux' ? ['--no-sandbox'] : [];
  const app = await _electron.launch({
    ...(executablePath ? { executablePath, args } : { args: [...args, '.'] }),
    env: { ...(process.env as Record<string, string>), SLEEP_CYCLE_USER_DATA_DIR: userData },
  });
  return { app, page: await app.firstWindow() };
}

// Only synthetic sleep records enter this disposable profile.
test('imports nights and keeps them and the theme after a restart', async () => {
  const first = await launch();
  const errors: string[] = [];
  const remoteRequests: string[] = [];
  first.page.on('pageerror', (error) => errors.push(error.message));
  first.page.on('request', (entry) => {
    if (!entry.url().startsWith('app://sleep-cycle-reader/')) remoteRequests.push(entry.url());
  });
  if (process.env.ELECTRON_APP_PATH)
    expect(await first.app.evaluate(({ app }) => app.isPackaged)).toBe(true);
  await expect(
    first.page.getByRole('heading', { name: 'Drop your Sleep Cycle export here.' }),
  ).toBeVisible();
  await first.page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(first.page.locator('.results-status')).toHaveText('35 nights');
  // Choose the theme the system does not ask for, so following it cannot pass for a saved choice.
  const systemTheme = await first.page.evaluate(() =>
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  );
  const chosen = systemTheme === 'dark' ? 'light' : 'dark';
  const html = first.page.locator('html');
  await expect(html).toHaveAttribute('data-theme', systemTheme);
  await first.page
    .getByRole('radio', { name: chosen === 'dark' ? 'Dark' : 'Light' })
    .click({ force: true });
  await expect(html).toHaveAttribute('data-theme', chosen);
  expect(await first.page.evaluate(() => localStorage.getItem('sleep-cycle-reader:theme'))).toBe(
    chosen,
  );

  // Native menu commands reach the sandboxed page.
  await first.app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.flatMap((item) => item.submenu?.items ?? [])
      .find((item) => item.label === 'Journal')
      ?.click();
  });
  await expect(first.page.getByRole('heading', { name: 'Sleep journal' })).toBeVisible();

  // Opening the settings does not check for updates: the request list below must stay empty.
  await first.app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu()
      ?.items.flatMap((item) => item.submenu?.items ?? [])
      .find((item) => item.label === 'Settings…')
      ?.click();
  });
  const settings = first.page.getByRole('dialog', { name: 'Settings' });
  // The local build was not installed by an installer. On Linux, electron-builder only marks the
  // unpacked folder as updatable when it also makes the deb.
  const executable = process.env.ELECTRON_APP_PATH;
  const updatable =
    executable &&
    (process.platform !== 'linux' ||
      existsSync(join(dirname(executable), 'resources', 'package-type')));
  await expect(
    settings.getByText(
      updatable ? 'Updates have not been checked yet.' : 'This copy does not update itself.',
    ),
  ).toBeVisible();
  await first.page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  // Bypass the size check of the interface to reach the service's own limit.
  const oversized = await first.page.evaluate(async () => {
    const form = new FormData();
    form.append('file', new File([new Uint8Array(40 * 1024 * 1024)], 'synthetic.csv'));
    const response = await fetch('/api/import', {
      method: 'POST',
      headers: { 'X-Requested-With': 'sleep-cycle-reader' },
      body: form,
    });
    return response.status;
  });
  expect(oversized).toBe(413);

  expect(await first.page.evaluate(() => 'require' in window || 'process' in window)).toBe(false);
  expect(await first.page.evaluate(() => window.open('https://example.com/'))).toBeNull();
  expect(errors).toEqual([]);
  expect(remoteRequests).toEqual([]);
  await first.app.close();

  expect(existsSync(join(userData, 'sleep.sqlite'))).toBe(true);
  // A clean shutdown checkpoints and removes the write-ahead log.
  expect(existsSync(join(userData, 'sleep.sqlite-wal'))).toBe(false);

  // With nights stored, the application opens on the first chart and never shows the import screen,
  // not even while loading.
  const second = await launch();
  await second.page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.welcome')) document.documentElement.dataset.sawWelcome = 'yes';
    }).observe(document, { childList: true, subtree: true });
  });
  await second.page.reload();
  await expect(second.page.locator('.results-status')).toHaveText('35 nights');
  await expect(second.page.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(second.page.locator('.welcome')).toHaveCount(0);
  await expect(second.page.locator('html')).not.toHaveAttribute('data-saw-welcome');
  await expect(second.page.locator('html')).toHaveAttribute('data-theme', chosen);
  await second.app.close();
});

test('menu commands chosen with no window open reach the next window', async () => {
  // Elsewhere, closing the last window quits the application.
  test.skip(process.platform !== 'darwin');
  const { app, page } = await launch();
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(page.locator('.results-status')).toHaveText('35 nights');

  async function reopenWith(label: string) {
    for (const window of app.windows()) await window.close();
    const opened = app.waitForEvent('window');
    await app.evaluate(({ Menu }, name) => {
      Menu.getApplicationMenu()
        ?.items.flatMap((item) => item.submenu?.items ?? [])
        .find((item) => item.label === name)
        ?.click();
    }, label);
    return opened;
  }

  const trends = await reopenWith('Trends');
  await expect(trends.getByRole('link', { name: 'Trends', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const search = await reopenWith('Search Nights');
  await expect(search.getByLabel('Search sleep notes or city')).toBeFocused();
  const importing = await reopenWith('Import Sleep Data…');
  await importing.waitForEvent('filechooser');
  await app.close();
});

test('a password encrypts the nights on disk and is asked for at the next start', async () => {
  const password = 'correct horse battery';
  // Argon2id is slow by design, and more so on shared runners.
  const slow = { timeout: 30_000 };
  const readable = () =>
    readdirSync(userData)
      .filter((name) => name.startsWith('sleep'))
      .filter((name) => {
        const content = readFileSync(join(userData, name));
        return content.includes('Quiet Harbor') || content.includes('SQLite format 3');
      });

  const first = await launch();
  await first.page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(first.page.locator('.results-status')).toHaveText('35 nights');
  expect(readable()).not.toEqual([]);
  await first.page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = first.page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Set a password…' }).click();
  await settings.getByLabel('New password', { exact: true }).fill(password);
  await settings.getByLabel('Repeat the new password').fill(password);
  await settings.getByRole('button', { name: 'Encrypt my data' }).click();
  await expect(settings.getByText('Your sleep data is now encrypted.')).toBeVisible(slow);
  expect(readable()).toEqual([]);
  await first.app.close();
  expect(readdirSync(userData).filter((name) => name.startsWith('sleep'))).toEqual([
    'sleep.sqlite',
  ]);

  const second = await launch();
  const field = second.page.getByRole('textbox', { name: 'Password', exact: true });
  await expect(field).toBeVisible();
  expect(await second.page.evaluate(async () => (await fetch('/api/dashboard')).status)).toBe(423);
  await field.fill('not the password');
  await field.press('Enter');
  await expect(second.page.getByRole('alert')).toHaveText('That password is not correct.', slow);
  await field.fill(password);
  await field.press('Enter');
  await expect(second.page.locator('.results-status')).toHaveText('35 nights', slow);

  if (process.platform === 'darwin') {
    // The application outlives its window, but not the access to the nights.
    await second.page.close();
    const opened = second.app.waitForEvent('window');
    await second.app.evaluate(({ app }) => app.emit('activate'));
    await expect(
      (await opened).getByRole('textbox', { name: 'Password', exact: true }),
    ).toBeVisible();
  }
  await second.app.close();
});
