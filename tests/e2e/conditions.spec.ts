import { expect, test } from '@playwright/test';
import { browserCsv } from '../fixtures/browser.js';

async function importSamples(page: import('@playwright/test').Page) {
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(page.locator('.results-status')).toContainText('35 nights in view');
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
  const theme = page.getByRole('combobox', { name: 'Color theme' });
  await theme.selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(theme).toHaveValue('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await theme.selectOption('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await theme.selectOption('dark');
  await importSamples(page);

  await page.setViewportSize({ width: isMobile ? 360 : 1000, height: 900 });
  for (const label of ['Overview', 'Sleep journal', 'Trends & rhythms', 'Compare conditions']) {
    const link = page.getByRole('link', { name: label, exact: true });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'location');
    if (!isMobile) {
      const circle = await link.locator('.nav-active-dot').boundingBox();
      const bounds = await link.boundingBox();
      expect(circle?.width).toBe(5);
      expect(circle?.height).toBe(5);
      expect(circle!.x + circle!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
    }
  }

  const compare = page.locator('#compare');
  await expect(compare.getByRole('heading', { name: 'Sleep quality by notes' })).toBeVisible();
  await expect(compare.locator('.overlap-note')).toContainText('35 nights overlap');
  const caffeine = compare
    .locator('tbody tr')
    .filter({ has: page.getByRole('rowheader', { name: 'Caffeine', exact: true }) });
  await expect(caffeine.locator('td').first()).toHaveText('18');
  await caffeine.getByRole('button', { name: 'Compare Caffeine', exact: true }).click();
  await expect(compare.locator('.cohort-card').first()).toContainText('Caffeine');
  await expect(compare.locator('.cohort-card').first().locator('dd').first()).toHaveText('18');
  await expect(compare.locator('.cohort-card').nth(1).locator('dd').first()).toHaveText('17');
  await expect(compare).toContainText('Overlap: 0 nights');
  await compare.getByRole('combobox', { name: 'Outcome', exact: true }).selectOption('asleep');
  await compare.getByRole('button', { name: 'Update comparison' }).click();
  await expect(compare.getByRole('heading', { name: 'Time asleep by notes' })).toBeVisible();
  await expect(compare.locator('.cohort-difference')).toContainText('min');

  await compare.locator('details.cohort-editors > summary').click();
  const cohortA = compare.locator('.cohort-editor').first();
  await cohortA.getByLabel('Through (inclusive)', { exact: true }).fill('2024-01-10');
  await cohortA.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(compare.locator('.cohort-card').first().locator('dd').first()).toHaveText('5');
  await expect(compare.locator('.cohort-card').nth(1).locator('dd').first()).toHaveText('17');
  await compare.getByRole('button', { name: 'Reset both cohorts' }).click();
  await expect(compare.locator('.overlap-note')).toContainText('35 nights overlap');
  await compare.locator('details.cohort-editors > summary').click();

  await page.locator('.advanced-filters > summary').click();
  const global = page.locator('.advanced-filters');
  await global
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Notes/ })
    .click();
  await global
    .getByRole('group', { name: 'Include notes', exact: true })
    .getByRole('checkbox', { name: /^Caffeine/ })
    .check();
  await expect(page.locator('.results-status')).toContainText('35 nights in view');
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.results-status')).toContainText('18 nights in view');
  await expect(compare.locator('.results-heading').first()).toContainText('18 nights in scope');
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect(page.locator('.results-status')).toContainText('35 nights in view');

  await global
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Measurements/ })
    .click();
  await page.locator('#global-add-measurement').selectOption('asleep');
  await page.locator('#global-asleep-min').fill('8');
  await page.locator('#global-asleep-max').fill('7');
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(global.getByRole('alert')).toContainText('Minimum must not exceed maximum');
  await expect(page.locator('.results-status')).toContainText('35 nights in view');
  await page.locator('#global-asleep-min').fill('6.5');
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.results-status')).toContainText('11 nights in view');
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();

  await compare.getByRole('combobox', { name: 'Group by', exact: true }).selectOption('weather');
  await compare.getByRole('button', { name: 'Update comparison' }).click();
  await expect(compare.getByRole('heading', { name: 'Time asleep by weather' })).toBeVisible();
  await expect(
    compare.locator('tbody tr').filter({ hasText: 'Not recorded' }).locator('td').first(),
  ).toHaveText('17');
  await compare.getByRole('combobox', { name: 'Group by', exact: true }).selectOption('city');
  await compare.getByRole('button', { name: 'Update comparison' }).click();
  await expect(compare.getByRole('heading', { name: 'Time asleep by cities' })).toBeVisible();
  await expect(compare.locator('tbody tr').filter({ hasText: 'Quiet Harbor' })).toContainText(
    'Low sample',
  );

  await global
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Cities/ })
    .click();
  await global
    .getByRole('group', { name: 'Include cities', exact: true })
    .getByRole('checkbox', { name: /^Quiet Harbor/ })
    .check();
  await global.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.locator('.results-status')).toContainText('1 night in view');
  await expect(compare.locator('.results-heading').first()).toContainText('1 nights in scope');
  await global.getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect(page.locator('.results-status')).toContainText('35 nights in view');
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
  await page.locator('.advanced-filters > summary').click();
  const global = page.locator('.advanced-filters');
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
  const compare = page.locator('#compare');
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
  await compare.getByRole('button', { name: 'Reset both cohorts' }).click();
  expect(await date.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(false);
  await cohortA.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(cohortA.getByRole('alert')).toHaveCount(0);
  expect(focusErrors).toEqual([]);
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
  await page.getByRole('combobox', { name: 'Color theme' }).selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
