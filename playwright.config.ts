import { randomUUID } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

/** What people rely on most runs in every engine. The rest runs in Chromium. */
const CORE = ['workflows.spec.ts', 'location.spec.ts', 'reliability.spec.ts', 'appointments.spec.ts', 'admin.spec.ts'];
const PORT = Number(process.env.PORT ?? 4317);
/** Made up for each run, and shared with the server and the tests through the environment. */
process.env.STUDYHUB_ADMIN_PASSWORD ??= `test ${randomUUID()}`;
process.env.STUDYHUB_ADMIN_SESSION_SECRET ??= randomUUID() + randomUUID();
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
    { name: 'webkit', testMatch: CORE, use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
    { name: 'firefox', testMatch: [...CORE, 'keyboard.spec.ts'], use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } } },
    // CHROME=1 adds an installed Google Chrome, which has the PDF viewer that Playwright's Chromium lacks.
    ...(process.env.CHROME ? [{ name: 'chrome', testMatch: [...CORE, 'keyboard.spec.ts'], use: { channel: 'chrome' } }] : []),
  ],
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: !process.env.CI },
});
