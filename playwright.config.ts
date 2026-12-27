import { defineConfig, devices } from '@playwright/test';

/** The tests for phones and tablets. */
const MOBILE = /mobile\.spec\.ts/;

/** Optional: point at an existing Chrome instead of Playwright's bundled browser. */
const chrome = {
  launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
};
/** One of Playwright's devices, drawn at one pixel per CSS pixel: theirs is far slower without a graphics card. */
const held = (device: string) => ({ ...devices[device], deviceScaleFactor: 1 });

// E2E tests run against the production build, served under the same base path as GitHub Pages.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true, // lets CI share the tests out between machines
  // Drawing without a graphics card takes every core, so one test at a time.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173/pickleball_1226/',
    trace: 'on-first-retry',
    // Keeps the title screen's moving view still: it slows every test down in software rendering.
    // E2E-02 turns it back on.
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: MOBILE,
      // A smaller window is quicker to draw, and still wide enough for the big-window layout.
      use: { ...chrome, ...devices['Desktop Chrome'], viewport: { width: 1000, height: 600 } },
    },
    // Phones and tablets held sideways, each in its own default browser's engine.
    { name: 'iphone', testMatch: MOBILE, use: held('iPhone 17 Pro landscape') },
    { name: 'ipad', testMatch: MOBILE, use: held('iPad Pro 11 landscape') },
    { name: 'android-phone', testMatch: MOBILE, use: { ...chrome, ...held('Pixel 9 landscape') } },
    {
      name: 'android-tablet',
      testMatch: MOBILE,
      use: { ...chrome, ...held('Galaxy Tab S9 landscape') },
    },
  ],
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/pickleball_1226/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
