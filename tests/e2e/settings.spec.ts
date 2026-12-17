import { expect, test, type Page, type Route } from '@playwright/test';
import type { UpdateState } from '../../src/lib/contracts.js';
import { browserCsv } from '../fixtures/browser.js';

type Desktop = Extract<UpdateState, { supported: true }>;

/** Stands in for the desktop service, which the web server under test does not have. */
async function desktopUpdates(page: Page, initial: Partial<Desktop> = {}) {
  const state: Desktop = {
    supported: true,
    currentVersion: '0.1.0',
    method: 'application',
    phase: 'idle',
    latestVersion: null,
    progress: 0,
    error: null,
    ...initial,
  };
  const actions: string[] = [];
  await page.route('**/api/updates', (route) => route.fulfill({ json: state }));
  await page.route('**/api/updates/*', async (route) => {
    const action = new URL(route.request().url()).pathname.split('/').at(-1)!;
    actions.push(action);
    if (action === 'check') Object.assign(state, { phase: 'available', latestVersion: '0.2.0' });
    if (action === 'download' && state.method === 'application')
      Object.assign(state, { phase: 'downloading', progress: 42 });
    if (action === 'install') state.phase = 'installing';
    await route.fulfill({ json: state });
  });
  return { state, actions };
}

test('settings explain that the web server does not update itself', async ({ page }) => {
  await page.goto('/');
  const opener = page.getByRole('button', { name: 'Settings', exact: true });
  await opener.click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByText('This copy does not update itself.')).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Check for updates' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(opener).toBeFocused();
});

test('an update is checked, downloaded and installed on request', async ({ page }, testInfo) => {
  const { state, actions } = await desktopUpdates(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByText('Installed: version 0.1.0')).toBeVisible();
  expect(actions).toEqual([]);

  await settings.getByRole('button', { name: 'Check for updates' }).click();
  await expect(settings.getByRole('status')).toHaveText('Version 0.2.0 is available.');
  await page.screenshot({ path: testInfo.outputPath('available.png') });
  await settings.getByRole('button', { name: 'Download' }).click();
  await expect(settings.getByRole('progressbar')).toHaveAttribute('value', '42');
  await page.screenshot({ path: testInfo.outputPath('downloading.png') });
  state.phase = 'ready';
  await settings.getByRole('button', { name: 'Restart and install' }).click();
  await expect(settings.getByRole('status')).toHaveText('Installing version 0.2.0…');
  state.phase = 'ready';
  state.error = 'The update was not installed.';
  await expect(settings.getByRole('alert')).toHaveText('The update was not installed.');
  expect(actions).toEqual(['check', 'download', 'install']);
});

test('checking at startup is a choice, and shows its result on the settings button', async ({
  page,
}, testInfo) => {
  const { actions } = await desktopUpdates(page, { method: 'browser' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const choice = page.getByRole('checkbox', { name: 'Check when the application opens' });
  await expect(choice).not.toBeChecked();
  await choice.check();
  expect(actions).toEqual([]);

  await page.reload();
  await page.getByRole('button', { name: 'Settings, update available' }).click();
  await expect(choice).toBeChecked();
  expect(actions).toEqual(['check']);
  await page.screenshot({ path: testInfo.outputPath('browser-update.png') });
  await page.getByRole('button', { name: 'Open download page' }).click();
  await expect.poll(() => actions).toEqual(['check', 'download']);

  await choice.uncheck();
  expect(await page.evaluate(() => localStorage.getItem('sleep-cycle-reader:check-updates'))).toBe(
    null,
  );
});

test('following an update survives a poll that fails', async ({ page }) => {
  const { state } = await desktopUpdates(page, { phase: 'available', latestVersion: '0.2.0' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings, update available' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('button', { name: 'Download' }).click();
  await expect(settings.getByRole('progressbar')).toBeVisible();

  const unavailable = (route: Route) =>
    route.fulfill({ status: 500, json: { error: 'Synthetic failure.' } });
  await page.route('**/api/updates', unavailable);
  await expect(settings.getByRole('alert')).toHaveText('Synthetic failure.');
  state.phase = 'ready';
  await page.unroute('**/api/updates', unavailable);
  await expect(settings.getByRole('button', { name: 'Restart and install' })).toBeVisible();
  await expect(settings.getByRole('alert')).toHaveCount(0);
});

const send = (page: Page, name: string) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('app-command', { detail })), name);

test('overlapping requests check for updates once', async ({ page }) => {
  const { actions } = await desktopUpdates(page);
  // The menu opens the window and checks, while the page checks by itself at startup.
  await page.addInitScript(() => {
    localStorage.setItem('sleep-cycle-reader:check-updates', 'startup');
    window.addEventListener('app-ready', () =>
      window.dispatchEvent(new CustomEvent('app-command', { detail: 'updates' })),
    );
  });
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/updates/check', async (route) => {
    await held;
    await route.fallback();
  });
  const checks: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') checks.push(request.url());
  });
  await page.goto('/');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await expect.poll(() => checks.length).toBeGreaterThan(0);
  await send(page, 'updates');
  answer();
  await expect(settings.getByRole('status')).toHaveText('Version 0.2.0 is available.');
  expect(checks).toHaveLength(1);
  expect(actions).toEqual(['check']);
});

test('the search command of the menu leaves the settings for the search field', async ({
  page,
}) => {
  await page.goto('/');
  // The field only exists when there are nights to search.
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  const search = page.getByLabel('Search sleep notes or city');
  await expect(search).toBeAttached();
  await send(page, 'search');
  await expect(settings).toBeHidden();
  await expect(search).toBeFocused();
});
