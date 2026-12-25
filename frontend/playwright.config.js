import { defineConfig } from '@playwright/test';

// Folosește Google Chrome instalat pe calculator. Fără Chrome: `npx playwright install chromium` și E2E_CHANNEL=chromium.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30000,
  // Rar, Chrome nu răspunde la deschiderea unui context nou. O reluare; Playwright o raportează ca „flaky”, nu o ascunde.
  retries: 1,
  fullyParallel: true,
  workers: 3,
  reporter: [['list']],
  use: { channel: process.env.E2E_CHANNEL ?? 'chrome', locale: 'ro-RO', actionTimeout: 6000, screenshot: 'only-on-failure', trace: 'retain-on-failure', viewport: { width: 1280, height: 800 } }
});
