import { defineConfig } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 8017

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, channel: 'chrome', viewport: { width: 1440, height: 900 }, screenshot: 'only-on-failure' },
  webServer: {
    // A real backend with an empty throwaway database, serving the built interface.
    command: `.venv\\Scripts\\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port ${PORT} --log-level warning`,
    cwd: '..',
    url: `http://localhost:${PORT}/api/me`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { CYBERGUARD_PORT: String(PORT), CYBERGUARD_DATA: join(mkdtempSync(join(tmpdir(), 'cyberguard-e2e-')), 'data') },
  },
})
