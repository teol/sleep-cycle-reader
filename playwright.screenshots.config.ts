import { defineConfig, devices } from '@playwright/test';

/** Takes the README screenshots in docs/images from invented nights: `yarn screenshots`. */
export default defineConfig({
  testDir: './tests/screenshots',
  // Playwright empties its output folder first: keep the results of the other suites.
  outputDir: './test-results/screenshots',
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:3232',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  },
  webServer: {
    command: 'node dist/index.js',
    url: 'http://127.0.0.1:3232/api/health',
    timeout: 30_000,
    reuseExistingServer: false,
    env: { PORT: '3232', DATABASE_PATH: ':memory:', SLEEP_CSV_PATH: '' },
  },
});
