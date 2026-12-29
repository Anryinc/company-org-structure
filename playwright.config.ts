import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: "http://127.0.0.1:4173/company-org-structure/",
    viewport: { width: 1280, height: 800 },
    locale: "ru-RU",
  },
  webServer: {
    command:
      "VITE_BASE_PATH=/company-org-structure/ npm run build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort --base /company-org-structure/",
    url: "http://127.0.0.1:4173/company-org-structure/",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
