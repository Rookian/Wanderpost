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
  retries: 0,   // a flaky test should fail, not hide behind a retry
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    // Google Chrome, not Playwright's Chromium: Chromium can't play H.264 videos, which
    // is what phones record (and what the fixture video is). Users run Chrome too.
    viewport: { width: 1280, height: 800 },
    locale: 'en-US',
    timezoneId: 'Asia/Makassar',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // CHROME_PATH: a Chrome at another place than the default install.
    ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : { channel: 'chrome' }),
  },
});
