import { expect, test, type Page, type Route } from '@playwright/test';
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

test('hidden Compare sends no request and catches up when shown again', async ({ page }) => {
  await page.goto('/');
  await importSamples(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/compare' || path === '/api/options') requests.push(path);
  });
  await openView(page, 'Compare');
  await page.locator('.cohort-editors > summary').click();
  await expect(page.locator('.cohort-editor').first().getByRole('status')).toHaveText(
    '35 nights match',
  );
  await expect(page.locator('.results')).toContainText('of 35 nights in view');

  await openView(page, 'Journal');
  requests.length = 0;
  await page.getByLabel('From wake date').fill('2024-01-08');
  await expect(page.locator('.results-status')).toHaveText('28 of 35 nights');
  await page.waitForTimeout(400);
  expect(requests).toEqual([]);

  await openView(page, 'Compare');
  await expect(page.locator('.results')).toContainText('of 28 nights in view');
  await expect(page.locator('.cohort-editor').first().getByRole('status')).toHaveText(
    '28 nights match',
  );
  await page.waitForTimeout(400);

  // Coming back without any change needs no new answer.
  requests.length = 0;
  await openView(page, 'Journal');
  await page.getByRole('button', { name: 'Quality', exact: true }).click();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeEnabled();
  await openView(page, 'Compare');
  await expect(page.locator('.results')).toContainText('of 28 nights in view');
  await page.waitForTimeout(400);
  expect(requests).toEqual([]);
});

test('Effects cancels a hidden request, retries a failure and reuses a successful result', async ({
  page,
}) => {
  await page.goto('/');
  await importSamples(page);
  // Observe only the first fetch. A retry alone cannot prove the hidden request was cancelled.
  const first = await page.evaluateHandle(() => {
    const fetch = window.fetch;
    const request = { signal: null as AbortSignal | null };
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url, location.href).pathname === '/api/note-effects') {
        request.signal = init?.signal ?? (input instanceof Request ? input.signal : null);
        window.fetch = fetch;
      }
      return fetch.call(window, input, init);
    };
    return request;
  });
  const aborted = () => first.evaluate(({ signal }) => signal?.aborted);
  let pending: Route;
  let requests = 0;
  await page.route('**/api/note-effects**', (route) => {
    requests++;
    if (requests === 1) {
      pending = route;
      return;
    }
    if (requests === 2) return route.fulfill({ status: 500, json: { error: 'Temporary failure' } });
    return route.continue();
  });
  await openView(page, 'Effects');
  await expect.poll(() => requests).toBe(1);
  expect(await aborted()).toBe(false);
  await openView(page, 'Journal');
  await expect.poll(aborted).toBe(true);
  await pending!.fulfill({ status: 500, json: { error: 'Stale failure' } });
  await openView(page, 'Effects');
  await expect(page.getByRole('alert')).toContainText('Temporary failure');
  await page.getByRole('button', { name: 'Try again' }).click();
  const heading = page.getByRole('heading', { name: 'Difference with the other nights' });
  await expect(heading).toBeVisible();
  await openView(page, 'Journal');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeEnabled();
  await openView(page, 'Effects');
  await expect(heading).toBeVisible();
  expect(requests).toBe(3);
});

test('choices that could not be counted again are withdrawn, except selected ones', async ({
  page,
}) => {
  await page.goto('/');
  await importSamples(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const filters = page.locator('#filters-panel');
  await filters
    .locator('details.disclosure > summary')
    .filter({ hasText: /^Cities/ })
    .click();
  const cities = filters.getByRole('group', { name: 'Include cities' }).getByRole('checkbox');
  await expect(cities).toHaveCount(2);
  await cities.first().check();
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.locator('.results-status')).toHaveText('1 of 35 nights');

  await page.route('**/api/options**', (route) =>
    route.fulfill({ status: 500, json: { error: 'Synthetic failure.' } }),
  );
  await filters.getByRole('button', { name: 'Close filters' }).click();
  // The date starts a count of its own. It has to fail too: once the route is restored, it would
  // otherwise succeed and remove the button before the click.
  const lastCount = page.waitForResponse(
    (response) =>
      response.url().includes('/api/options') && response.url().includes('from=2024-01-03'),
  );
  await page.getByLabel('From wake date').fill('2024-01-03');
  await page.getByRole('button', { name: 'Filters' }).click();
  expect((await lastCount).status()).toBe(500);
  await expect(filters.getByRole('alert')).toContainText('could not be counted');
  await expect(filters.getByRole('alert')).toBeInViewport();
  await expect(cities).toHaveCount(1);
  await expect(cities.first()).toBeChecked();
  await expect(filters.locator('.option-count')).toHaveCount(0);

  await page.unroute('**/api/options**');
  await filters.getByRole('button', { name: 'Count again' }).click();
  await expect(filters.getByRole('alert')).toHaveCount(0);
  await expect(cities).toHaveCount(2);
  await cities.first().uncheck();
});

test('an invalid minimum is explained and replaced by the one in use', async ({ page }) => {
  await page.goto('/');
  await importSamples(page);
  await openView(page, 'Compare');
  const minimum = page.getByLabel('Minimum nights per group');
  await minimum.fill('10');
  await minimum.press('Tab');
  await expect(page.locator('.results tbody tr').first()).toBeVisible();
  for (const invalid of ['0', '', '2.5']) {
    await minimum.fill(invalid);
    await minimum.press('Tab');
    await expect(minimum).toHaveValue('10');
    await expect(page.locator('.settings').getByRole('alert')).toContainText('Still using 10');
  }
  await minimum.fill('5');
  await minimum.press('Tab');
  await expect(minimum).toHaveValue('5');
  await expect(page.locator('.settings').getByRole('alert')).toHaveCount(0);
});
