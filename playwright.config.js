// @ts-check
// UI tests: a real Wanderpost server per test (test/helpers/server.js) in Chromium.
// WhatsApp, Google maps, places and the spelling service are simulated
// (test/ui/fixtures.js), so the tests run offline and never post anything.
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'test/ui',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    locale: 'en-US',
    timezoneId: 'Asia/Makassar',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // A locally installed Chrome can be used instead of Playwright's own Chromium.
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
});
