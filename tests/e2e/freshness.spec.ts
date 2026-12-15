import { expect, test, type Page } from '@playwright/test';
import type { DashboardResponse } from '../../src/lib/contracts.js';
import { browserCsv } from '../fixtures/browser.js';

async function importSamples(page: Page) {
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
}
const openView = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).click();

test('a single perfect night draws finite coordinates in Trends', async ({ page }) => {
  await page.goto('/');
  await importSamples(page);
  await page.route('**/api/dashboard**', async (route) => {
    const body = (await (await route.fetch()).json()) as DashboardResponse;
    await route.fulfill({ json: { ...body, trend: [{ ...body.trend[0]!, quality: 100 }] } });
  });
  await page.reload();
  await openView(page, 'Trends');
  const chart = page.getByRole('img', { name: /^Time asleep in hours/ });
  await expect(chart).toBeVisible();
  expect(await chart.innerHTML()).not.toMatch(/NaN|Infinity/);
  await expect(chart.getByText('80%', { exact: true })).toBeVisible();
  await expect(chart.getByText('100%', { exact: true })).toBeVisible();
});
