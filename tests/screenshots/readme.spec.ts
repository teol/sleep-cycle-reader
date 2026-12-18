import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { demoCsv } from '../fixtures/demo.js';

const images = fileURLToPath(new URL('../../docs/images/', import.meta.url));

async function shoot(page: Page, name: string, theme: 'light' | 'dark') {
  // Nothing may still be moving or loading.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.waitForTimeout(400);
  const png = (await page.screenshot()).toString('base64');
  // Chromium encodes WebP, less than half the size of a PNG, without another tool.
  const encoder = await page.context().newPage();
  const webp = await encoder.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', 0.82).split(',')[1]!;
  }, png);
  await encoder.close();
  writeFileSync(`${images}${name}-${theme}.webp`, Buffer.from(webp, 'base64'));
}

for (const theme of ['light', 'dark'] as const) {
  test(`README screenshots, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
      name: 'demo.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(demoCsv),
    });
    await expect(page.locator('.results-status')).toHaveText('240 nights');
    await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();
    const view = (name: string) => page.getByRole('link', { name, exact: true }).click();

    await view('Overview');
    await shoot(page, 'overview', theme);

    await view('Journal');
    await page
      .getByRole('button', { name: /^View night of / })
      .nth(2)
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shoot(page, 'night', theme);
    await page.getByRole('button', { name: 'Close night details' }).click();

    await view('Trends');
    await shoot(page, 'trends', theme);

    await view('Effects');
    await expect(page.getByRole('region', { name: 'Differences by note' })).toBeVisible();
    await shoot(page, 'effects', theme);

    await page.getByRole('button', { name: /^Compare Glass of wine on Snoring time: / }).click();
    await expect(page.getByRole('heading', { name: 'Snoring time by notes' })).toBeVisible();
    // A and B come into view once loaded: show the ranking above them as well.
    await expect(page.locator('#view-compare .cohorts')).toBeFocused();
    await page.waitForTimeout(800);
    await page.locator('#view-compare').evaluate((element) => (element.scrollTop = 0));
    await shoot(page, 'compare', theme);
  });
}
