// E2E: the main flow against the real preview server and live CoinGecko data.
// 1) Click the SOL example → pipeline runs → memo panel appears with a score.
// 2) Gibberish input → honest error panel, no invented data.
import { expect, test } from '@playwright/test'

test('SOL example produces a sourced memo', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('token-input')).toBeVisible()
  await page.getByRole('button', { name: /SOL — Solana/ }).click()
  await expect(page.getByTestId('pipeline-panel')).toBeVisible()
  await expect(page.getByTestId('memo-panel')).toBeVisible({ timeout: 270_000 })
  // Scoped to the memo panel: the pipeline log also contains "Score …/100".
  await expect(page.getByTestId('memo-panel').getByText(/Score \d+\/100/)).toBeVisible()
  await expect(page.getByText('Key metrics')).toBeVisible()
  await expect(page.getByText('Risk flags')).toBeVisible()
  await expect(page.getByText(/Data by CoinGecko/i)).toBeVisible()
  await expect(page.getByTestId('price-chart')).toBeVisible()
})

test('unknown token shows an honest error, not invented data', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('token-input').fill('ZZZZQQQNOTREAL123')
  await page.getByTestId('run-button').click()
  await expect(page.getByTestId('error-panel')).toBeVisible({ timeout: 120_000 })
  await expect(page.getByTestId('memo-panel')).toHaveCount(0)
})
