require('dotenv').config();
const { defineConfig, devices } = require('@playwright/test');

const headed = process.env.HEADED === '1';
const slowMo = Number(process.env.SLOW_MO_MS || 0);

module.exports = defineConfig({
  testDir: './tests',
  testMatch: ['**/*.spec.js'],
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'output/html-report', open: 'never' }],
    ['json', { outputFile: 'output/playwright-results.json' }],
    ['./status-reporter.js']
  ],
  outputDir: 'output/test-artifacts',
  use: {
    headless: !headed,
    launchOptions: { slowMo },
    actionTimeout: 10_000,
    navigationTimeout: 45_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    ignoreHTTPSErrors: false
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } }
    },
    {
      name: 'mobile-iphone-webkit',
      use: { ...devices['iPhone 13'], defaultBrowserType: 'webkit' }
    }
  ]
});
