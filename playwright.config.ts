import { defineConfig, devices } from '@playwright/test';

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
    // Optional: point at an existing Chrome instead of Playwright's bundled browser.
    launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
  },
  projects: [
    {
      name: 'chromium',
      // A smaller window is quicker to draw, and still wide enough for the big-window layout.
      use: { ...devices['Desktop Chrome'], viewport: { width: 1000, height: 600 } },
    },
  ],
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/pickleball_1226/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
