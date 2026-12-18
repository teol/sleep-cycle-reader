import { expect, test } from '@playwright/test';
import { browserCsv } from '../fixtures/browser.js';

test('note effects profile each note and open its comparison', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  await page.getByRole('button', { name: 'Dismiss import confirmation' }).click();

  await page.getByRole('link', { name: 'Effects', exact: true }).click();
  const effects = page.locator('#view-effects');
  await expect(effects.getByRole('heading', { level: 1, name: 'Note effects' })).toBeVisible();
  await expect(effects).toContainText('does not cause it');
  const table = effects.getByRole('region', { name: 'Differences by note' });
  // Five nights at least by default: the notes of a single night are left out.
  await expect(table.getByRole('rowheader')).toHaveText(['Caffeine', 'Late']);
  await expect(table.locator('thead th')).toHaveText([
    'Note',
    'Nights',
    'Sleep quality',
    'Time asleep',
    'Time to fall asleep',
    'Regularity',
    'Snoring time',
  ]);
  const caffeine = table.locator('tbody tr').filter({ hasText: 'Caffeine' });
  await expect(caffeine.locator('td').first()).toHaveText('18');

  // Caffeine nights have the same mean quality as the others: no clear effect, shown faded.
  const quality = caffeine.getByRole('button', { name: /^Compare Caffeine on Sleep quality: / });
  await expect(quality).toContainText('No clear effect');
  const ink3 = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--ink-3)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(quality).toHaveCSS('color', ink3);
  await expect(quality.locator('.amount')).toHaveCSS('font-weight', '430');

  await effects.getByLabel('Minimum nights per note').fill('1');
  await effects.getByLabel('Minimum nights per note').blur();
  await expect(table.getByRole('rowheader')).toHaveText([
    'A peaceful night.',
    'Caffeine',
    'Late',
    'no screens',
    'Read a book',
  ]);

  // The table scrolls on its own, and every difference is reachable from the keyboard.
  await table.focus();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: /^Compare A peaceful night\. on Sleep quality: / }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('note-effects.png'), fullPage: true });

  const comparisons: URL[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/compare') comparisons.push(url);
  });
  await caffeine.getByRole('button', { name: /^Compare Caffeine on Time asleep: / }).click();
  await expect(page.getByRole('link', { name: 'Compare', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const compare = page.locator('#view-compare');
  await expect(compare.getByRole('heading', { name: 'Time asleep by notes' })).toBeVisible();
  await expect(compare.getByRole('combobox', { name: 'Outcome', exact: true })).toHaveValue(
    'asleep',
  );
  const cards = compare.locator('.cohort-card');
  await expect(cards.first()).toContainText('Caffeine');
  await expect(cards.first().locator('dd').first()).toHaveText('18');
  await expect(cards.nth(1)).toContainText('All other nights (not Caffeine)');
  await expect(cards.nth(1).locator('dd').first()).toHaveText('17');
  await expect(compare.locator('.cohorts')).toBeFocused();
  // Once the ranking above has loaded, the comparison that was asked for is still in sight.
  await expect(cards.first()).toBeInViewport();
  // One request, already with the outcome and the groups that were asked for.
  expect(comparisons.map((url) => Object.fromEntries(url.searchParams))).toMatchObject([
    { metric: 'asleep', groupBy: 'note', a: '{"notes":["caffeine"]}' },
  ]);

  // Back to the effects with the keyboard: Enter opens the comparison on that outcome.
  await page.getByRole('link', { name: 'Effects', exact: true }).click();
  await caffeine.getByRole('button', { name: /^Compare Caffeine on Snoring time: / }).focus();
  await page.keyboard.press('Enter');
  await expect(compare.getByRole('heading', { name: 'Snoring time by notes' })).toBeVisible();
  await expect(cards.first()).toContainText('Caffeine');

  // From a night, each of its notes leads to its effect.
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page
    .getByRole('button', { name: /^View night of / })
    .first()
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Effect of Caffeine' }).click();
  await expect(page.getByRole('link', { name: 'Effects', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(table.getByRole('rowheader', { name: 'Caffeine' })).toBeFocused();
  await expect(table.locator('tr.focused')).toHaveText(/Caffeine/);
  // The note was shown once: coming back later shows the table as usual.
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.getByRole('link', { name: 'Effects', exact: true }).click();
  await expect(table.getByRole('rowheader', { name: 'Caffeine' })).toBeVisible();
  await expect(table.locator('tr.focused')).toHaveCount(0);
  // Compare keeps what was chosen there, and is not set again to the last cell opened.
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await compare.getByRole('combobox', { name: 'Outcome', exact: true }).selectOption('quality');
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.getByRole('link', { name: 'Compare', exact: true }).click();
  await expect(compare.getByRole('combobox', { name: 'Outcome', exact: true })).toHaveValue(
    'quality',
  );
  expect(errors).toEqual([]);
});

test('a difference focused from the keyboard is never under the note column', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/#effects');
  await page.getByLabel('Choose a Sleep Cycle CSV export').setInputFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(browserCsv),
  });
  await expect(page.locator('.results-status')).toHaveText('35 nights');
  const table = page.getByRole('region', { name: 'Differences by note' });
  const caffeine = table.locator('tbody tr').filter({ hasText: 'Caffeine' });
  const buttons = caffeine.getByRole('button');
  await buttons.first().focus();
  for (let step = 1; step < 5; step++) await page.keyboard.press('Tab');
  await expect(buttons.last()).toBeFocused();
  for (let step = 1; step < 5; step++) await page.keyboard.press('Shift+Tab');
  await expect(buttons.first()).toBeFocused();
  await expect(async () => {
    const note = (await caffeine.getByRole('rowheader').boundingBox())!;
    const button = (await buttons.first().boundingBox())!;
    expect(button.x).toBeGreaterThanOrEqual(note.x + note.width - 1);
  }).toPass();
});
