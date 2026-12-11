import { defineConfig, devices } from '@playwright/test'

// Portable by default: CI (and any normal machine) uses the Chromium that
// `npx playwright install chromium` downloaded, with no proxy and no
// machine-specific paths.
//
// Some sandboxed dev VMs are different: headless Chromium there reaches the
// internet only via a local forward proxy (scripts/local-proxy.mjs, :18080,
// which injects the egress-proxy auth from the environment at runtime —
// never committed), and Playwright's own browser download may be blocked,
// so a manually downloaded Chromium binary has to be pointed at. That setup
// is opt-in via environment variables, and is ignored entirely in CI:
//
//   node scripts/local-proxy.mjs   # in another terminal
//   PLAYWRIGHT_CHROME=/path/to/chrome \
//   PLAYWRIGHT_PROXY=http://127.0.0.1:18080 \
//     npm run test:e2e
//
// When PLAYWRIGHT_PROXY is set, the TEST-ONLY flags below are added too:
// --ignore-certificate-errors / --disable-web-security exist because such a
// VM's MITM egress proxy intermittently breaks CORS preflights (see
// scripts/proxy.mjs); the shipped app makes standard CORS requests that
// work in a normal browser, and CI runs without any of these flags.
const isCI = Boolean(process.env.CI)
const localChrome = isCI ? undefined : process.env.PLAYWRIGHT_CHROME
const localProxy = isCI ? undefined : process.env.PLAYWRIGHT_PROXY

const proxyArgs = localProxy
  ? [
      `--proxy-server=${localProxy}`,
      '--proxy-bypass-list=localhost;127.0.0.1;::1',
      '--ignore-certificate-errors',
      '--disable-web-security',
    ]
  : []

export default defineConfig({
  testDir: './e2e',
  // Generous: one investigation hits live CoinGecko + public Solana RPCs,
  // which rate-limit shared IPs (a dev VM's, and CI runners' too) — the
  // pipeline backs off on 429s and walks several RPC endpoints, so a memo
  // can legitimately take minutes. Every network call is timeout-bounded
  // in the data layer, so this is a budget for retries, not for hangs.
  timeout: 300_000,
  retries: 1,
  workers: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    ignoreHTTPSErrors: Boolean(localProxy),
    launchOptions: {
      // Undefined unless PLAYWRIGHT_CHROME is set locally: Playwright then
      // uses its own installed Chromium.
      executablePath: localChrome,
      args: ['--no-sandbox', ...proxyArgs],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // `npm run preview` binds 127.0.0.1 explicitly (see package.json).
    // Without --host, Vite preview binds "localhost", which Node >= 17 can
    // resolve to ::1 only — the server then looks up in the log while this
    // 127.0.0.1 URL never answers, and Playwright times out waiting for it.
    command: 'npm run preview',
    url: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173',
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
})
