import { expect, test, type Page } from '@playwright/test';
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
