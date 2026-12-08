import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 45_000,
  use: {
    baseURL: process.env.AVELUNE_TEST_URL ?? 'http://127.0.0.1:3210',
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
});
