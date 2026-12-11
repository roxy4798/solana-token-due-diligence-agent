// Screenshot helper: drives the real app in headless Chromium (system
// binary, no download) and captures the required screenshots from LIVE data:
//  1. home (empty state)
//  2. SOL memo (full memo, scrolled to top)
//  3. SOL memo — metrics + chart section
//  4. BONK memo (higher-risk example)
// Assumes `npm run preview` is already serving http://127.0.0.1:4173 (or PREVIEW_BASE_URL).
import { chromium } from 'playwright'
import { chromiumProxyArgs } from './proxy.mjs'

const BASE = process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:4173'
// Playwright 1.49 defaults to the headless-shell build in headless mode;
// this VM's CDN downloads time out, so we use the full Chromium 1148
// binary downloaded manually into the Playwright cache (see BUILD_REPORT.md).
const CHROME =
  process.env.PLAYWRIGHT_CHROME ||
  '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', ...chromiumProxyArgs()],
})
const page = await browser.newPage({
  viewport: { width: 1280, height: 900 },
  ignoreHTTPSErrors: true,
})
try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.screenshot({ path: 'screenshots/01-home.png' })
  console.log('01-home.png')

  await page.getByRole('button', { name: /SOL — Solana/ }).click()
  await page.getByTestId('memo-panel').waitFor({ timeout: 180_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'screenshots/02-sol-memo.png', fullPage: true })
  console.log('02-sol-memo.png (full page)')
  await page.getByText('Key metrics').scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'screenshots/03-sol-metrics-chart.png' })
  console.log('03-sol-metrics-chart.png')

  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /BONK — Bonk/ }).click()
  await page.getByTestId('memo-panel').waitFor({ timeout: 180_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'screenshots/04-bonk-memo.png', fullPage: true })
  console.log('04-bonk-memo.png (full page)')
} finally {
  await browser.close()
}
console.log('Screenshots done.')
