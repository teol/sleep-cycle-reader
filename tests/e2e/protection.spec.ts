import { expect, test, type Page } from '@playwright/test';
import type { ProtectionState } from '../../src/lib/contracts.js';
import { browserCsv } from '../fixtures/browser.js';

type Desktop = Extract<ProtectionState, { supported: true }>;
const PASSWORD = 'correct horse battery';

/** Stands in for the desktop service: the web server under test never encrypts its database. */
async function desktopProtection(page: Page, initial: Partial<Desktop> = {}) {
  const state: Desktop = { supported: true, encrypted: false, locked: false, ...initial };
  const actions: { action: string; input: unknown }[] = [];
  await page.route(/\/api\/(dashboard|options|compare|nights)/, (route) =>
    state.locked
      ? route.fulfill({ status: 423, json: { error: 'Your sleep data is locked.' } })
      : route.fallback(),
  );
  await page.route('**/api/protection', (route) => route.fulfill({ json: state }));
  await page.route('**/api/protection/*', async (route) => {
    const action = new URL(route.request().url()).pathname.split('/').at(-1)!;
    const input = route.request().postDataJSON() as { password?: string } | null;
    actions.push({ action, input });
    if (input && action !== 'enable' && input.password !== PASSWORD)
      return route.fulfill({ status: 403, json: { error: 'That password is not correct.' } });
    if (action === 'enable') state.encrypted = true;
    if (action === 'disable' || action === 'start-over') state.encrypted = false;
    state.locked = action === 'lock';
    return route.fulfill({ json: state });
  });
  return { state, actions };
}
async function importSamples(page: Page) {
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
}
async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  return page.getByRole('dialog', { name: 'Settings' });
}

test('settings explain that the web server does not encrypt', async ({ page }) => {
  await page.goto('/');
  const settings = await openSettings(page);
  await expect(settings.getByText('This copy does not encrypt its data.')).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Set a password…' })).toHaveCount(0);
});

async function expectIgnoredDrop(page: Page) {
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['pending'], 'pending.csv', { type: 'text/csv' }));
    return data;
  });
  for (const type of ['dragover', 'drop']) {
    const prevented = await page.evaluate(
      ({ type, transfer }) => {
        const event = new DragEvent(type, { cancelable: true, dataTransfer: transfer });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      },
      { type, transfer },
    );
    expect(prevented).toBe(true);
    await expect(page.getByText('Drop to import your nights')).toHaveCount(0);
  }
}

test('a file dropped before the first dashboard response never reaches a locked database', async ({
  page,
}) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const locked = { status: 423, json: { error: 'Your sleep data is locked.' } };
  await page.route('**/api/dashboard**', async (route) => {
    await promise;
    await route.fulfill(locked);
  });
  let uploads = 0;
  await page.route('**/api/import', (route) => {
    uploads++;
    return route.fulfill(locked);
  });
  await page.goto('/');
  await expect(page.getByText('Opening your nights…')).toBeVisible();
  await expectIgnoredDrop(page);
  await expect(page.getByLabel('Choose a Sleep Cycle CSV export')).toHaveCount(0);
  resolve();
  await expect(page.getByRole('heading', { name: 'Your nights are locked.' })).toBeVisible();
  expect(uploads).toBe(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose another file' })).toHaveCount(0);
});

test('a locked application shows nothing but the password', async ({ page }, testInfo) => {
  const { actions } = await desktopProtection(page, { encrypted: true, locked: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your nights are locked.' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Views' })).toHaveCount(0);
  const chooser = page.getByLabel('Choose a Sleep Cycle CSV export');
  await expect(chooser).toHaveCount(0);
  const uploads: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/import')) uploads.push(request.url());
  });
  await expectIgnoredDrop(page);
  const password = page.getByRole('textbox', { name: 'Password', exact: true });
  await expect(password).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('locked.png') });

  // The native menu stays available, but its commands have nothing to show.
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('app-command', { detail: 'journal' })),
  );
  const settings = await openSettings(page);
  await expect(settings.getByText('Your sleep data is encrypted and locked.')).toBeVisible();
  await page.keyboard.press('Escape');

  await password.fill('not the password');
  await password.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That password is not correct.');
  await page.screenshot({ path: testInfo.outputPath('refused.png') });
  await password.fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(password).toHaveCount(0);
  await expect(chooser).toBeEnabled();
  expect(uploads).toEqual([]);
  expect(actions.map(({ action }) => action)).toEqual(['unlock', 'unlock']);
});

test('a failure after unlocking can be retried', async ({ page }) => {
  await desktopProtection(page, { encrypted: true, locked: true });
  await page.goto('/');
  const failing = /\/api\/dashboard/;
  const password = page.getByRole('textbox', { name: 'Password', exact: true });
  await password.fill(PASSWORD);
  await page.route(failing, (route) =>
    route.fulfill({ status: 500, json: { error: 'Synthetic failure.' } }),
  );
  await password.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Synthetic failure.');
  await expect(page.getByLabel('Choose a Sleep Cycle CSV export')).toHaveCount(0);
  await page.unroute(failing);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(password).toHaveCount(0);
});

test('a lost password leaves a way to start again', async ({ page }, testInfo) => {
  const { actions } = await desktopProtection(page, { encrypted: true, locked: true });
  await page.goto('/');
  const startOver = page.getByRole('button', { name: 'Start again without these nights' });
  await expect(startOver).toBeHidden();
  await page.getByText('Forgot your password?').click();
  await page.screenshot({ path: testInfo.outputPath('forgotten.png') });
  await startOver.click();
  await expect(page.getByRole('heading', { name: 'Your nights are locked.' })).toHaveCount(0);
  expect(actions).toEqual([{ action: 'start-over', input: null }]);
});

test('a password is set, then removed, from the settings', async ({ page }, testInfo) => {
  const { actions } = await desktopProtection(page);
  await page.goto('/');
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Set a password…' }).click();
  const next = settings.getByLabel('New password', { exact: true });
  const repeated = settings.getByLabel('Repeat the new password');
  await expect(next).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('enable.png') });
  const encrypt = settings.getByRole('button', { name: 'Encrypt my data' });

  await next.fill('too short');
  await repeated.fill('too short');
  await encrypt.click();
  await expect(settings.getByRole('alert')).toHaveText('Use at least 12 characters.');
  await next.fill(PASSWORD);
  await repeated.fill(`${PASSWORD}!`);
  await encrypt.click();
  await expect(settings.getByRole('alert')).toHaveText('The two new passwords are different.');
  expect(actions).toEqual([]);
  await settings.getByLabel('Show what I type').check();
  await expect(next).toHaveAttribute('type', 'text');
  await repeated.fill(PASSWORD);
  await encrypt.click();
  await expect(settings.getByRole('status').last()).toHaveText('Your sleep data is now encrypted.');
  await page.screenshot({ path: testInfo.outputPath('encrypted.png') });

  await settings.getByRole('button', { name: 'Change password…' }).click();
  await expect(settings.getByLabel('Current password')).toBeFocused();
  // Nothing typed survives the dialog.
  await settings.getByLabel('Current password').fill('typed then abandoned');
  await page.keyboard.press('Escape');
  await openSettings(page);
  await settings.getByRole('button', { name: 'Remove password…' }).click();
  await expect(settings.getByLabel('Current password')).toHaveValue('');
  await settings.getByLabel('Current password').fill(PASSWORD);
  await settings.getByRole('button', { name: 'Remove password', exact: true }).click();
  await expect(settings.getByRole('button', { name: 'Set a password…' })).toBeVisible();
  expect(actions.map(({ action }) => action)).toEqual(['enable', 'disable']);
});

test('locking by hand or after inactivity removes the nights from the page', async ({ page }) => {
  await page.clock.install();
  const { actions } = await desktopProtection(page, { encrypted: true });
  await page.goto('/');
  await importSamples(page);
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  let settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Lock now' }).click();
  const password = page.getByRole('textbox', { name: 'Password', exact: true });
  await expect(password).toBeVisible();
  await expect(page.locator('.results-status')).toHaveCount(0);
  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(page.locator('.results-status')).toHaveText('35 nights');

  // Off unless chosen.
  await page.clock.runFor('02:00:00');
  await expect(page.locator('.results-status')).toBeVisible();
  settings = await openSettings(page);
  await settings
    .getByLabel('Lock when the application is not used')
    .selectOption({ label: 'After 5 minutes' });
  await page.keyboard.press('Escape');
  await page.clock.runFor('04:00');
  await page.keyboard.press('Shift');
  await page.clock.runFor('04:00');
  await expect(page.locator('.results-status')).toBeVisible();
  await page.clock.runFor('01:30');
  await expect(password).toBeVisible();

  // A long wait on the lock screen does not count against the next session.
  await page.clock.runFor('06:00');
  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.clock.runFor('00:30');
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  expect(actions.map(({ action }) => action)).toEqual(['lock', 'unlock', 'lock', 'unlock']);
});

test('a delay that cannot be saved lasts as long as the window', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (this === window.localStorage)
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  await page.clock.install();
  await desktopProtection(page, { encrypted: true });
  await page.goto('/');
  await importSamples(page);
  let settings = await openSettings(page);
  await settings
    .getByLabel('Lock when the application is not used')
    .selectOption({ label: 'After 5 minutes' });
  await expect(settings.getByRole('status')).toHaveText(
    'This choice applies until this window closes: it could not be saved.',
  );
  await page.keyboard.press('Escape');
  const password = page.getByRole('textbox', { name: 'Password', exact: true });
  await page.clock.runFor('06:00');
  await expect(password).toBeVisible();
  await expect(page.locator('.results-status')).toHaveCount(0);

  // Locking reloaded the page: the choice is still in effect.
  await password.fill(PASSWORD);
  await password.press('Enter');
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  settings = await openSettings(page);
  await expect(settings.getByLabel('Lock when the application is not used')).toHaveValue('5');
  await page.keyboard.press('Escape');
  await page.clock.runFor('06:00');
  await expect(password).toBeVisible();
});

test('a delay that nothing can keep is refused', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
  });
  await page.clock.install();
  await desktopProtection(page, { encrypted: true });
  await page.goto('/');
  await importSamples(page);
  const settings = await openSettings(page);
  const delay = settings.getByLabel('Lock when the application is not used');
  await delay.selectOption({ label: 'After 5 minutes' });
  await expect(settings.getByRole('alert')).toHaveText(
    'This choice could not be saved. Nothing was changed.',
  );
  await expect(delay).toHaveValue('0');
  await page.keyboard.press('Escape');
  await page.clock.runFor('06:00');
  await expect(page.locator('.results-status')).toHaveText('35 nights');
});

test('a change that leaves the data locked removes the nights from the page', async ({ page }) => {
  const { state } = await desktopProtection(page);
  // Encrypted, but the new file could not be opened again.
  await page.route('**/api/protection/enable', (route) => {
    Object.assign(state, { encrypted: true, locked: true });
    return route.fulfill({ json: state });
  });
  await page.goto('/');
  await importSamples(page);
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  const settings = await openSettings(page);
  await settings.getByRole('button', { name: 'Set a password…' }).click();
  await settings.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await settings.getByLabel('Repeat the new password').fill(PASSWORD);
  await settings.getByRole('button', { name: 'Encrypt my data' }).click();
  await expect(page.getByRole('textbox', { name: 'Password', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden();
  await expect(page.locator('.results-status')).toHaveCount(0);
});
