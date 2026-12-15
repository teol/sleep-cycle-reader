import { defineConfig } from '@playwright/test';

// Set ELECTRON_APP_PATH to test a packaged executable instead of the local build.
export default defineConfig({
  testDir: './tests/electron',
  outputDir: './test-results/electron',
  workers: 1,
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
});
