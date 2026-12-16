import { expect, test, type Page } from '@playwright/test';
import type { DashboardResponse } from '../../src/lib/contracts.js';
import { browserCsv } from '../fixtures/browser.js';

async function openTrends(page: Page) {
  await page.goto('/');
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
  await page.getByRole('link', { name: 'Trends', exact: true }).click();
}
const chart = (page: Page, name: string) => page.getByRole('slider', { name, exact: true });

test('every measurement follows the same dates, and a bar opens its night', async ({ page }) => {
  await openTrends(page);
  const gallery = page.getByRole('region', { name: 'All measurements' });
  for (const name of [
    'Regularity',
    'Bedtime',
    'Wake time',
    'Sleep quality',
    'Time in bed',
    'Time asleep',
    'Time to fall asleep',
    'Snoring time',
    'Breathing disruptions',
    'Coughing',
    'Ambient noise',
    'Steps',
    'Ambient light',
  ])
    await expect(chart(page, name)).toBeVisible();
  await expect(gallery.getByText('Jan 22 – Feb 4, 2024')).toBeVisible();
  await expect(gallery.getByRole('button', { name: 'Later nights' })).toBeDisabled();

  const quality = chart(page, 'Sleep quality');
  await quality.focus();
  await page.keyboard.press('End');
  await expect(quality).toHaveAttribute('aria-valuetext', 'Sun, Feb 4, 2024: 84%');
  // The same night is lit and read out in the other charts.
  await expect(page.locator('[data-metric="bedtime"] .figure')).toHaveText(
    /12:00 AM\s*Sun, Feb 4, 2024/,
  );
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toHaveText(
    'Saturday, February 3, 2024',
  );
  await page.keyboard.press('Escape');
  await expect(quality).toBeFocused();

  await gallery.getByRole('button', { name: 'Earlier nights' }).click();
  await expect(gallery.getByText('Jan 8 – Jan 21, 2024')).toBeVisible();
});

test('longer periods lead to their days, and a chart can be enlarged', async ({ page }) => {
  await openTrends(page);
  const gallery = page.getByRole('region', { name: 'All measurements' });
  await gallery.getByRole('button', { name: 'Months', exact: true }).click();
  const asleep = chart(page, 'Time asleep');
  await asleep.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await expect(asleep).toHaveAttribute('aria-valuetext', /^January 2024: 6h 45m/);
  await page.keyboard.press('Enter');
  await expect(gallery.getByRole('button', { name: 'Weeks', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await gallery.getByRole('button', { name: 'All', exact: true }).click();
  await gallery.getByRole('button', { name: 'Enlarge Sleep quality' }).click();
  const lowest = page.locator('[data-metric="quality"]').getByText(/^Lowest/);
  await expect(lowest).toContainText('50%');
  await lowest.getByRole('button').click();
  await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toHaveText(
    'Monday, January 1, 2024',
  );
});

test('a missing measurement is neither drawn nor counted as zero', async ({ page }) => {
  await openTrends(page);
  await page.route('**/api/dashboard**', async (route) => {
    const body = (await (await route.fetch()).json()) as DashboardResponse;
    const trend = [{ ...body.trend[0]!, light: null, regularity: null, coughing: 0 }];
    await route.fulfill({ json: { ...body, trend } });
  });
  await page.reload();
  const light = page.locator('[data-metric="light"]');
  await expect(light.getByText('Not recorded on these dates.')).toBeVisible();
  await expect(light.locator('.mark')).toHaveCount(0);
  await expect(page.locator('[data-metric="coughing"] .mark')).toHaveCount(1);
  for (const svg of await page.locator('.gallery .canvas svg').all())
    expect(await svg.innerHTML()).not.toMatch(/NaN|Infinity|undefined/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
});

test('the chosen chart stays in place when the side panel reflows the charts', async ({ page }) => {
  await openTrends(page);
  // Four columns without the panel, two with it.
  await page.setViewportSize({ width: 1440, height: 900 });
  const steps = chart(page, 'Steps');
  const top = async () => Math.round((await steps.boundingBox())!.y);
  await steps.scrollIntoViewIfNeeded();
  const before = await top();
  await steps.click({ position: { x: 5, y: 60 } });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(2);

  // Scrolling while reading moves the reference: closing must not go back to the first one.
  await page.getByRole('region', { name: 'All measurements' }).hover();
  await page.mouse.wheel(0, -150);
  await expect.poll(async () => (await top()) - before).toBeGreaterThan(100);
  const scrolled = await top();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => Math.abs((await top()) - scrolled)).toBeLessThanOrEqual(2);
});

test('an enlarged chart starts below the sticky controls', async ({ page }) => {
  await openTrends(page);
  // The controls take one row, then two.
  for (const size of [
    { width: 1280, height: 720 },
    { width: 390, height: 664 },
  ]) {
    await page.setViewportSize(size);
    // The height of the controls is measured again one frame after a resize.
    await expect
      .poll(() =>
        page.locator('.gallery').evaluate((gallery) => {
          const bar = gallery.querySelector<HTMLElement>('.bar')!;
          return gallery.style.getPropertyValue('--bar') === `${bar.offsetHeight}px`;
        }),
      )
      .toBe(true);
    const toggle = page.locator('[data-metric="onset"] header button');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const controls = (await page.locator('.gallery .bar').boundingBox())!;
    const title = page.locator('[data-metric="onset"] header');
    await expect
      .poll(async () => (await title.boundingBox())!.y, { message: `${size.width}px` })
      .toBeGreaterThanOrEqual(controls.y + controls.height);
    await toggle.click();
  }
});

test('paging back to the latest nights follows them again after an import', async ({ page }) => {
  await openTrends(page);
  const gallery = page.getByRole('region', { name: 'All measurements' });
  await gallery.getByRole('button', { name: 'Earlier nights' }).click();
  await expect(gallery.getByText('Jan 8 – Jan 21, 2024')).toBeVisible();
  await gallery.getByRole('button', { name: 'Later nights' }).click();
  await expect(gallery.getByText('Jan 22 – Feb 4, 2024')).toBeVisible();

  // Served in memory: the imported nights are shared with the other tests and must not change.
  await page.route('**/api/dashboard**', async (route) => {
    const body = (await (await route.fetch()).json()) as DashboardResponse;
    const added = { ...body.trend.at(-1)!, id: 'added', date: '2024-02-10' };
    await route.fulfill({ json: { ...body, trend: [...body.trend, added] } });
  });
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(gallery.getByText('Jan 28 – Feb 10, 2024')).toBeVisible();
});
