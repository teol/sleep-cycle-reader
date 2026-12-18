import { expect, test, type Page, type Route } from '@playwright/test';
import type { DashboardResponse, SleepNight, TrendPoint } from '../../src/lib/contracts.js';
import { browserCsv } from '../fixtures/browser.js';

async function importSamples(page: Page) {
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
}
const slider = (page: Page) =>
  page.getByRole('slider', { name: 'Nights by bedtime and wake time' });

// Served in memory: the imported nights are shared with the other tests and must not change.
test('a night and a nap on the same wake date can both be pointed at', async ({ page }) => {
  await page.goto('/');
  await importSamples(page);
  const date = '2024-01-12';
  const night = { date, bedtime: '2024-01-11 23:00:00', wakeTime: '2024-01-12 07:00:00' };
  const nap = { date, bedtime: '2024-01-12 14:00:00', wakeTime: '2024-01-12 15:00:00' };
  await page.route('**/api/dashboard**', async (route) => {
    const body = (await (await route.fetch()).json()) as DashboardResponse;
    const others = body.trend.filter((point) => point.date !== date);
    const model = body.trend[0] as TrendPoint;
    const at = others.findIndex((point) => point.date > date);
    others.splice(at, 0, { ...model, ...night, id: 'night' }, { ...model, ...nap, id: 'nap' });
    await route.fulfill({ json: { ...body, trend: others } });
  });
  await page.route(/\/api\/nights\/(night|nap)$/, async (route) => {
    const model = (await (await page.request.get('/api/dashboard')).json()).nights[0] as SleepNight;
    const session = route.request().url().endsWith('nap') ? nap : night;
    await route.fulfill({ json: { ...model, ...session } });
  });
  await page.reload();
  const sky = slider(page);
  await expect(sky).toBeVisible();
  const box = (await sky.boundingBox())!;
  const x = ((11 + 0.5) / 35) * box.width;
  const tip = page.locator('.sky .tip');

  // The nap lies outside the hours shown, so its mark sits on an edge of the plot.
  await sky.hover({ position: { x, y: box.height / 2 } });
  await expect(tip).toContainText('11:00 PM to 7:00 AM');
  await sky.hover({ position: { x, y: 2 } });
  const atTop = await tip.textContent();
  await sky.hover({ position: { x, y: box.height - 2 } });
  expect(`${atTop} ${await tip.textContent()}`).toContain('2:00 PM to 3:00 PM');

  await sky.click({ position: { x, y: box.height / 2 } });
  await expect(page.getByRole('dialog')).toContainText('11:00 PM');
});

test('the chart keeps its position after reading a night with the keyboard', async ({ page }) => {
  await page.goto('/');
  await importSamples(page);
  const sky = slider(page);
  await sky.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Tuesday, January 2, 2024' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sky).toBeFocused();
  await expect(sky).toHaveAttribute('aria-valuenow', '2');
  await page.keyboard.press('ArrowRight');
  await expect(sky).toHaveAttribute('aria-valuenow', '3');

  // Nights read from the panel move the position too.
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Next night' }).click();
  await expect(page.getByRole('heading', { name: 'Thursday, January 4, 2024' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sky).toHaveAttribute('aria-valuenow', '4');
});

test('moving to a listed night discards a pending request and keeps the original opener', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await importSamples(page);
  const pending: Route[] = [];
  await page.route('**/api/nights/*', (route) => {
    pending.push(route);
  });
  const sky = slider(page);
  await sky.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('PageUp');
  await page.keyboard.press('PageUp');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('heading', { name: 'Monday, January 15, 2024' })).toBeFocused();
  await expect.poll(() => pending.length).toBe(1);
  // January 16 is the oldest night on the current journal page.
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByText('Opening this night…')).toHaveCount(0);
  await pending[0]!.fulfill({ status: 500, json: { error: 'Late failure' } });
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Tuesday, January 16, 2024');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(pending).toHaveLength(1);
  if (!isMobile) {
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => pending.length).toBe(2);
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await pending[1]!.fulfill({ status: 500, json: { error: 'Late failure' } });
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close filters' })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(sky).toBeFocused();
});

test('a night that fails to load is announced under its own date', async ({ page }) => {
  await page.goto('/');
  await importSamples(page);
  const sky = slider(page);
  await sky.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('PageUp');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('heading', { name: 'Monday, January 8, 2024' })).toBeVisible();

  await page.route('**/api/nights/*', (route) =>
    route.fulfill({ status: 500, json: { error: 'Synthetic failure.' } }),
  );
  await panel.getByRole('button', { name: 'Previous night' }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByRole('heading')).toHaveText('Sunday, January 7, 2024');
  await page.unroute('**/api/nights/*');
  await panel.getByRole('button', { name: 'Try again' }).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Sunday, January 7, 2024');
});

// Chromium has no window controls here: the CSS variables take the values Windows would give.
test('the header stays clear of the Windows caption buttons at every width', async ({ page }) => {
  const captions = 138;
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/env\(titlebar-area-x,[^)]*\)/g, '0px')
      .replace(/env\(titlebar-area-width,[^)]*\)/g, `calc(100vw - ${captions}px)`);
    await route.fulfill({ response, body });
  });
  await page.goto('/');
  await importSamples(page);
  for (const width of [380, 460, 760, 761, 900, 901, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const button = (await page.getByRole('button', { name: 'Import', exact: true }).boundingBox())!;
    expect(button.x + button.width, `${width}px`).toBeLessThanOrEqual(width - captions);
    const search = (await page.getByLabel('Search sleep notes or city').boundingBox())!;
    expect(search.width, `${width}px`).toBeGreaterThan(80);
  }
});
