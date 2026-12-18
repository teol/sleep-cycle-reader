import { expect, test } from '@playwright/test';
import type { DashboardResponse } from '../../src/lib/contracts.js';
import { browserCsv } from '../fixtures/browser.js';
import { csv } from '../fixtures/synthetic.js';

// Only synthetic sleep records enter this server or its screenshots/traces.
test('import, explore, filter, sort and inspect nights on a local production build', async ({
  page,
  request,
}, testInfo) => {
  const errors: string[] = [];
  const remoteRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (entry) => {
    if (!entry.url().startsWith('http://127.0.0.1:3231/')) remoteRequests.push(entry.url());
  });
  await page.goto('/');
  const dataset = (await (await request.get('/api/dashboard')).json()).dataset;
  if (dataset.count === 0) {
    await expect(
      page.getByRole('heading', { name: 'Drop your Sleep Cycle export here.' }),
    ).toBeVisible();
  }
  const upload = page.getByLabel('Choose a Sleep Cycle CSV export');
  await upload.setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(
    page.getByRole('status').filter({ hasText: 'already present and skipped' }),
  ).toBeVisible();
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  // Clearing the native selection lets the same export be chosen again immediately.
  await expect(upload).toHaveValue('');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'You sleep 6h 51m a night, usually from 12:00 AM to 8:00 AM.',
  );
  await page.screenshot({ path: testInfo.outputPath('overview.png') });

  // The night chart is a slider: arrows choose a night, Enter opens it, Escape returns to it.
  const sky = page.getByRole('slider', { name: 'Nights by bedtime and wake time' });
  await sky.focus();
  await page.keyboard.press('Home');
  await expect(sky).toHaveAttribute('aria-valuetext', /^Monday, January 1, 2024: in bed 12:00 AM/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const night = page.getByRole('dialog');
  await expect(night.getByRole('heading', { name: 'Tuesday, January 2, 2024' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(night.getByRole('heading', { name: 'Wednesday, January 3, 2024' })).toBeVisible();
  await night.getByRole('button', { name: 'Previous night' }).click();
  await expect(night.getByRole('heading', { name: 'Tuesday, January 2, 2024' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(night).toHaveCount(0);
  await expect(sky).toBeFocused();

  await page.getByRole('link', { name: 'Trends', exact: true }).click();
  await expect(page.getByRole('img', { name: /^Time asleep in hours/ })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
  expect(await page.evaluate(() => innerWidth <= document.documentElement.clientWidth + 1)).toBe(
    true,
  );
  for (const [index, day] of [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ].entries()) {
    await expect(page.locator('.weekday-row').nth(index)).toHaveAttribute(
      'aria-label',
      new RegExp(`^${day}:`),
    );
  }

  // An oversized file is refused before it is sent.
  let uploads = 0;
  const countUploads = (entry: { url(): string }) => {
    if (entry.url().endsWith('/api/import')) uploads += 1;
  };
  page.on('request', countUploads);
  await upload.setInputFiles({
    name: 'oversized.csv',
    mimeType: 'text/csv',
    buffer: Buffer.alloc(16 * 1024 * 1024 + 1, 120),
  });
  await expect(page.getByText('Upload exceeds the 16 MiB limit.')).toBeVisible();
  expect(uploads).toBe(0);
  page.off('request', countUploads);

  // Duplicate uploads must not grow the dataset.
  await upload.setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(
    page.getByRole('status').filter({ hasText: '0 nights imported. 35 already present' }),
  ).toBeVisible();
  await expect(page.locator('.results-status')).toHaveText('35 nights');

  await upload.setInputFiles({
    name: 'unfinished.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      csv([
        {
          'Woke up': '1970-01-01 00:00:00',
          'Time in bed (seconds)': '0',
          'Time asleep (seconds)': '0',
        },
      ]),
    ),
  });
  await expect(
    page.getByRole('status').filter({ hasText: '1 unfinished session ignored.' }),
  ).toBeVisible();
  await expect(page.locator('.results-status')).toHaveText('35 nights');

  // Journal paging and sorting must not reload the comparison panel.
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sleep quality by notes' })).toBeVisible();
  const compareRequests: string[] = [];
  page.on('request', (entry) => {
    if (entry.url().includes('/api/compare')) compareRequests.push(entry.url());
  });
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await expect(page.locator('.sleep-table tbody tr')).toHaveCount(20);
  await page.getByRole('button', { name: 'Quality', exact: true }).click();
  await expect(page.locator('.sleep-table tbody tr').first()).toContainText('84%');
  await page.getByRole('button', { name: 'Wake date', exact: true }).click();
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(page.locator('.page-number')).toHaveText('2 / 2');
  expect(compareRequests).toEqual([]);
  await page.getByRole('button', { name: 'Last 30 days', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('30 of 35 nights');
  await expect(page.getByLabel('From wake date')).toHaveValue('2024-01-06');
  await expect(page.getByLabel('To wake date')).toHaveValue('2024-02-04');

  await page.getByRole('button', { name: 'All time', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.getByRole('button', { name: 'Quality', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Quality', exact: true })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  await expect(page.locator('.sleep-table tbody tr').first()).toContainText('84%');
  await page.getByRole('button', { name: 'Quality', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Quality', exact: true })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await expect(page.locator('.sleep-table tbody tr').first()).toContainText('50%');

  await page.getByRole('combobox', { name: 'Minimum quality' }).selectOption('80');
  await expect(page.locator('.results-status')).toHaveText('5 of 35 nights');
  await page.getByRole('combobox', { name: 'Minimum quality' }).selectOption('0');
  await page.getByRole('searchbox', { name: 'Search sleep notes or city' }).fill('Quiet Harbor');
  await expect(page.locator('.results-status')).toHaveText('1 of 35 nights');
  await expect(page.locator('.sleep-table tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'View night of Saturday, January 6, 2024' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Saturday, January 6, 2024' })).toBeVisible();
  await expect(dialog).toContainText('Read a book; no screens');
  await expect(dialog).toContainText('Quiet Harbor');
  await expect(dialog).toContainText('Time to fall asleep');
  await expect(dialog).toContainText('1,010 hPa');
  await expect(dialog).toContainText(/Alertness accuracy\s*95%/);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();

  await page
    .getByRole('searchbox', { name: 'Search sleep notes or city' })
    .fill('there are no nights like this');
  await expect(page.getByRole('heading', { name: 'No nights match.' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.getByLabel('From wake date').fill('2025-01-01');
  await page.getByLabel('To wake date').fill('2024-01-01');
  await expect(page.locator('#date-error')).toContainText(
    'Start date must be on or before end date',
  );
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await upload.setInputFiles({
    name: 'invalid.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('not;sleep;data\n'),
  });
  await expect(page.getByRole('alert')).toContainText('CSV is missing required columns');
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.getByRole('button', { name: 'Dismiss import error' }).click();

  // Dropping a file anywhere in the window imports it, like choosing one.
  const transfer = await page.evaluateHandle((content) => {
    const data = new DataTransfer();
    data.items.add(new File([content], 'synthetic.csv', { type: 'text/csv' }));
    return data;
  }, browserCsv);
  await page.locator('body').dispatchEvent('dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop to import your nights')).toBeVisible();
  await page.locator('body').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(page.getByText('Drop to import your nights')).toHaveCount(0);
  await expect(page.getByText('0 nights imported. 35 already present')).toBeVisible();
  expect(remoteRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('importing the same file again refreshes the journal and re-anchors relative dates', async ({
  page,
}) => {
  await page.goto('/');
  const chooser = page.getByLabel('Choose a Sleep Cycle CSV export');
  const file = { name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from(browserCsv) };
  await chooser.setInputFiles(file);
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page.getByRole('button', { name: 'Last 30 days' }).click();
  await expect(page.getByLabel('To wake date')).toHaveValue('2024-02-04');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.locator('.page-number')).toHaveText('2 / 2');

  // Simulate a later wake date without adding a record to the shared test database.
  await page.route('**/api/dashboard**', async (route) => {
    const body = (await (await route.fetch()).json()) as DashboardResponse;
    body.dataset.lastDate = '2024-02-05';
    await route.fulfill({ json: body });
  });
  await chooser.setInputFiles(file);
  await expect(page.getByLabel('From wake date')).toHaveValue('2024-01-07');
  await expect(page.getByLabel('To wake date')).toHaveValue('2024-02-05');
  await expect(page.locator('.page-number')).toHaveText('1 / 2');
});
