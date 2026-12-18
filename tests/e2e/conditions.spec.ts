import { expect, test } from '@playwright/test';
import { browserCsv } from '../fixtures/browser.js';

async function importSamples(page: import('@playwright/test').Page) {
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
}

test('themes, advanced filters, condition rankings and independent cohorts', async ({
  page,
  isMobile,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Until someone chooses, the theme follows the system, including while the page is open.
  const theme = page.getByRole('radiogroup', { name: 'Color theme' });
  await expect(theme.getByRole('radio')).toHaveCount(2);
  await expect(theme.getByRole('radio', { name: 'Dark' })).toBeChecked();
  // Both names remain accessible without taking up space beside the icons.
  for (const name of ['Light', 'Dark']) {
    const label = theme.getByText(name, { exact: true });
    expect((await label.boundingBox())?.width).toBeLessThanOrEqual(1);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(theme.getByRole('radio', { name: 'Light' })).toBeChecked();
  // Choosing the theme already on screen is a choice too: it stops following the system.
  await theme.getByRole('radio', { name: 'Light' }).click({ force: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(theme.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await theme.getByRole('radio', { name: 'Dark' }).check({ force: true });
  await importSamples(page);

  await page.setViewportSize({ width: isMobile ? 360 : 1000, height: 900 });
  for (const label of ['Overview', 'Journal', 'Trends', 'Compare']) {
    const link = page.getByRole('link', { name: label, exact: true });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    // Exactly one view is exposed at a time.
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  }

  const compare = page.locator('#view-compare');
  await expect(compare.getByRole('heading', { name: 'Sleep quality by notes' })).toBeVisible();
  await expect(compare.locator('.overlap-note')).toContainText('35 nights are in both');
  const caffeine = compare
    .locator('tbody tr')
    .filter({ has: page.getByRole('rowheader', { name: 'Caffeine', exact: true }) });
  await expect(caffeine.locator('td').first()).toHaveText('18');
  await caffeine.getByRole('button', { name: 'Compare Caffeine', exact: true }).click();
  await expect(compare.locator('.cohort-card').first()).toContainText('Caffeine');
  await expect(compare.locator('.cohort-card').first().locator('dd').first()).toHaveText('18');
  await expect(compare.locator('.cohort-card').nth(1).locator('dd').first()).toHaveText('17');
  await expect(compare).toContainText('No night is in both groups');
  await compare.getByRole('combobox', { name: 'Outcome', exact: true }).selectOption('asleep');
  await expect(compare.getByRole('heading', { name: 'Time asleep by notes' })).toBeVisible();
  await expect(compare.locator('.cohort-difference')).toContainText('min');

  await compare.locator('details.cohort-editors > summary').click();
  const cohortA = compare.locator('.cohort-editor').first();
  await cohortA.getByLabel('Through (inclusive)', { exact: true }).fill('2024-01-10');
  await cohortA.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(compare.locator('.cohort-card').first().locator('dd').first()).toHaveText('5');
  await expect(compare.locator('.cohort-card').nth(1).locator('dd').first()).toHaveText('17');
  await compare.getByRole('button', { name: 'Reset A and B' }).click();
  await expect(compare.locator('.overlap-note')).toContainText('35 nights are in both');
  await compare.locator('details.cohort-editors > summary').click();

  await page.getByRole('button', { name: 'Filters' }).click();
  const global = page.locator('#filters-panel');
  await global
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Notes/ })
    .click();
  await global
    .getByRole('group', { name: 'Include notes', exact: true })
    .getByRole('checkbox', { name: /^Caffeine/ })
    .check();
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('18 of 35 nights');
  await expect(compare.locator('.results-heading').first()).toContainText('18 nights in view');
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('35 nights');

  await global
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Measurements/ })
    .click();
  await page.locator('#global-add-measurement').selectOption('asleep');
  await page.locator('#global-asleep-min').fill('8');
  await page.locator('#global-asleep-max').fill('7');
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(global.getByRole('alert')).toContainText('Minimum must not exceed maximum');
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.locator('#global-asleep-min').fill('6.5');
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('11 of 35 nights');
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();

  // The panel covers the view at this width, which is inert until the panel closes.
  await page.getByRole('button', { name: 'Close filters' }).click();
  await compare.getByRole('combobox', { name: 'Group by', exact: true }).selectOption('weather');
  await expect(compare.getByRole('heading', { name: 'Time asleep by weather' })).toBeVisible();
  await expect(
    compare.locator('tbody tr').filter({ hasText: 'Not recorded' }).locator('td').first(),
  ).toHaveText('17');
  await compare.getByRole('combobox', { name: 'Group by', exact: true }).selectOption('city');
  await expect(compare.getByRole('heading', { name: 'Time asleep by cities' })).toBeVisible();
  await expect(compare.locator('tbody tr').filter({ hasText: 'Quiet Harbor' })).toContainText(
    'Low sample',
  );

  await page.getByRole('button', { name: 'Filters' }).click();
  await global
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Cities/ })
    .click();
  await global
    .getByRole('group', { name: 'Include cities', exact: true })
    .getByRole('checkbox', { name: /^Quiet Harbor/ })
    .check();
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('1 of 35 nights');
  await expect(compare.locator('.results-heading').first()).toContainText('1 night in view');
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('conditions-dark.png'), fullPage: true });
  expect(errors).toEqual([]);
});

test('filter validation stays visible and reset clears incomplete native dates', async ({
  page,
  isMobile,
}) => {
  const focusErrors: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('not focusable')) focusErrors.push(message.text());
  });
  await page.goto('/');
  await importSamples(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const global = page.locator('#filters-panel');
  const measurements = global
    .locator('details.disclosure')
    .filter({ has: page.locator('summary').filter({ hasText: /^Measurements/ }) });
  await measurements.locator(':scope > summary').click();
  await page.locator('#global-add-measurement').selectOption('quality');
  await page.locator('#global-quality-min').fill('101');
  await measurements.locator(':scope > summary').click();
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(measurements).toHaveAttribute('open', '');
  await expect(global.getByRole('alert')).toContainText('Sleep quality');
  await expect(page.locator('#global-quality-min')).toBeFocused();
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();
  expect(focusErrors).toEqual([]);

  // Desktop Chromium exposes segmented date fields; mobile uses its native picker instead.
  if (isMobile) return;
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  const compare = page.locator('#view-compare');
  await compare.locator('details.cohort-editors > summary').click();
  const cohortA = compare.locator('.cohort-editor').first();
  const date = cohortA.getByLabel('From (inclusive)', { exact: true });
  async function partialDate() {
    await date.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('02');
    expect(
      await date.evaluate((input: HTMLInputElement) => ({
        value: input.value,
        badInput: input.validity.badInput,
      })),
    ).toEqual({ value: '', badInput: true });
  }
  await partialDate();
  await cohortA.getByRole('button', { name: 'Reset filters', exact: true }).click();
  expect(await date.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(false);
  await cohortA.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(cohortA.getByRole('alert')).toHaveCount(0);
  await partialDate();
  await compare.getByRole('button', { name: 'Reset A and B' }).click();
  expect(await date.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(false);
  await cohortA.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(cohortA.getByRole('alert')).toHaveCount(0);
  expect(focusErrors).toEqual([]);
});

test('choices and counts follow the other filters, before anything is applied', async ({
  page,
}) => {
  await page.goto('/');
  await importSamples(page);
  const filters = page.locator('#filters-panel');
  const list = (name: string) =>
    filters.locator('details.disclosure > summary').filter({ hasText: new RegExp(`^${name}`) });
  const city = (name: string) =>
    filters.getByRole('group', { name: 'Include cities' }).getByRole('checkbox', { name });

  await page.getByRole('button', { name: 'Filters' }).click();
  await list('Cities').click();
  await expect(city('Quiet Harbor 1 nights')).toBeVisible();
  await page.getByRole('button', { name: 'Close filters' }).click();

  // The only night in Quiet Harbor is January 6.
  await page.getByLabel('From wake date').fill('2024-01-08');
  await page.getByRole('button', { name: 'Filters' }).click();
  await expect(city('Testville 28 nights')).toBeVisible();
  await expect(city('Quiet Harbor')).toHaveCount(0);

  await list('Weather').click();
  await filters
    .getByRole('group', { name: 'Include weather' })
    .getByRole('checkbox', { name: 'Sunny 14 nights' })
    .check();
  await expect(city('Testville 14 nights')).toBeVisible();
  await expect(filters.getByRole('status')).toHaveText('14 nights match');
  await expect(page.locator('.results-status')).toHaveText('28 of 35 nights');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.locator('.results-status')).toHaveText('14 of 35 nights');
});

test('counts arriving late do not close the section being read', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.goto('/');
  await importSamples(page);
  await page.route('**/api/options**', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Filters' }).click();
  const filters = page.locator('#filters-panel');
  const sections = filters.locator('details.disclosure');
  for (const section of await sections.all()) await section.locator(':scope > summary').click();
  release();
  await expect(filters.getByRole('status')).toHaveText('35 nights match');
  for (const section of await sections.all()) await expect(section).toHaveAttribute('open', '');
});

test('theme controls still work when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('radio', { name: 'Light' }).check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
