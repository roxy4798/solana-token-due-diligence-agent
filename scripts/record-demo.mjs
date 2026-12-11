// Records REAL app footage for the demo video (no fake UI) via Xvfb +
// ffmpeg x11grab. (Playwright's built-in video capture writes no file in
// this VM — its screencast produces nothing; see BUILD_REPORT.md.)
// One continuous session: home -> SOL memo (scroll) -> BONK memo (scroll).
// Requires: Xvfb on :99 (Xvfb :99 -screen 0 1280x900x24) and the preview
// server on http://127.0.0.1:4173 (or PREVIEW_BASE_URL). Output: video/raw/session.mp4 (1280x900, 15fps).

import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { chromiumProxyArgs } from './proxy.mjs'

const BASE = process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:4173'
const DISPLAY = process.env.DISPLAY || ':99'
mkdirSync('video/raw', { recursive: true })

const ffmpeg = spawn(
  'ffmpeg',
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'x11grab',
    '-video_size',
    '1280x900',
    '-framerate',
    '15',
    '-i',
    DISPLAY,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    'video/raw/session.mp4',
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
)
await new Promise((r) => setTimeout(r, 1500))
console.log('recording started')

const CHROME =
  process.env.PLAYWRIGHT_CHROME ||
  '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: false,
  args: [
    '--no-sandbox',
    '--window-size=1280,900',
    '--window-position=0,0',
    '--disable-dev-shm-usage',
    ...chromiumProxyArgs(),
  ],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: true,
  })
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)

  for (const token of [/SOL — Solana/, /BONK — Bonk/]) {
    await page.getByRole('button', { name: token }).click()
    await page.getByTestId('memo-panel').waitFor({ timeout: 270_000 })
    await page.waitForTimeout(2500)
    await page.getByText('Key metrics').scrollIntoViewIfNeeded()
    await page.waitForTimeout(1500)
    await page.getByText('Risk flags').scrollIntoViewIfNeeded()
    await page.waitForTimeout(1500)
    await page.getByText('Sources — every number, traced').scrollIntoViewIfNeeded()
    await page.waitForTimeout(1500)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(1200)
  }
} finally {
  await browser.close()
}
console.log('browser closed, stopping recording')
ffmpeg.stdin.write('q')
await new Promise((resolve) => {
  ffmpeg.on('exit', resolve)
  setTimeout(resolve, 10000)
})
console.log('Recording done: video/raw/session.mp4')
