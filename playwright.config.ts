import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4317);
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: '60%',
  timeout: 25_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  // Tests run against the production build, so the service worker is the real one.
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 }, screenshot: 'only-on-failure', acceptDownloads: true, actionTimeout: 5_000 },
  projects: [
    { name: 'chromium' },
    // The core workflows also run in the engines behind Safari and Firefox.
    { name: 'webkit', testMatch: 'workflows.spec.ts', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
    { name: 'firefox', testMatch: 'workflows.spec.ts', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: !process.env.CI },
});
