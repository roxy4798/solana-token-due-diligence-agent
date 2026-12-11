import { defineConfig, devices } from '@playwright/test'

// Headless Chromium in this VM reaches the internet via a local forward
// proxy (scripts/local-proxy.mjs, :18080) that injects the egress-proxy
// auth from the environment at runtime — never committed. Start it before
// running e2e:  node scripts/local-proxy.mjs
// --disable-web-security is TEST-ONLY (see scripts/proxy.mjs): the VM's
// MITM egress proxy intermittently breaks CORS preflights; the shipped app
// makes standard CORS requests that work in a normal browser.
const CHROMIUM_PROXY_ARGS = [
  '--proxy-server=http://127.0.0.1:18080',
  '--proxy-bypass-list=localhost;127.0.0.1;::1',
  '--ignore-certificate-errors',
  '--disable-web-security',
]

export default defineConfig({
  testDir: './e2e',
  // Generous: one investigation hits live CoinGecko + public Solana RPCs,
  // which rate-limit this VM's shared IP — the holders step alone can take
  // minutes while web3.js backs off across 4 RPC endpoints.
  timeout: 300_000,
  retries: 1,
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    ignoreHTTPSErrors: true,
    // Playwright 1.49 defaults to the headless-shell build; use the full
    // Chromium 1148 binary downloaded manually into the cache (BUILD_REPORT.md).
    launchOptions: {
      executablePath:
        process.env.PLAYWRIGHT_CHROME ||
        '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
      args: ['--no-sandbox', ...CHROMIUM_PROXY_ARGS],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run preview',
    url: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
