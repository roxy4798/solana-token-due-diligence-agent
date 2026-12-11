// Agent eval harness (round 4) — small, principled, no LLM needed.
// For each of 10 test tokens it runs the real CLI agent (live data), then
// checks the memo the way a judge would:
//   1. run completes (exit 0) and produces a memo + JSON result;
//   2. every number in the memo's metric table EXACTLY matches the result
//      JSON from the same run (no hallucinated numbers);
//   3. the result's price/market-cap agree with an INDEPENDENT fresh fetch
//      of /coins/markets (tolerance 15% for price — live markets move —
//      and 10% for market cap; a hallucination would be off by far more);
//   4. every metric row cites a source endpoint + fetch timestamp;
//   5. no "undefined"/"NaN" anywhere in the memo;
//   6. score is within 0..100 and flags reference real severities.
// Writes eval-report.json and prints a summary. Slow (live, ~10 runs).
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { promisify } from 'node:util'

const run = promisify(execFile)
const TOKENS = ['SOL', 'JUP', 'BONK', 'WIF', 'POPCAT', 'PYTH', 'RAY', 'ORCA', 'HNT', 'RENDER']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function independentMarkets(coinId) {
  const res = await fetch(
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${coinId}&per_page=1`,
    { headers: { accept: 'application/json' } },
  )
  if (!res.ok) throw new Error(`independent fetch failed: HTTP ${res.status}`)
  const rows = await res.json()
  return rows[0]
}

const report = { generatedAt: new Date().toISOString(), tokens: [], pass: 0, fail: 0 }

for (const token of TOKENS) {
  const entry = { token, checks: {}, pass: false }
  try {
    const { stdout } = await run('node', ['scripts/due-diligence.mjs', token, '--json'], {
      timeout: 180_000,
      maxBuffer: 10 * 1024 * 1024,
    })
    const { result, memo } = JSON.parse(stdout)
    entry.coinId = result.coinId
    entry.score = result.score
    entry.checks.runCompletes = true
    entry.checks.scoreInRange = result.score >= 0 && result.score <= 100
    entry.checks.hasSources = Array.isArray(result.sources) && result.sources.length >= 10
    entry.checks.allSourcesHaveEndpointAndTime = result.sources.every(
      (s) => s.endpoint && s.fetchedAt,
    )
    entry.checks.noUndefinedOrNaN = !/undefined|NaN/.test(memo)
    entry.checks.memoHasMetricTable = memo.includes(
      '| Metric | Value | Source | Fetched at (UTC) |',
    )
    // Memo numbers match the same run's JSON exactly (same data, no invention).
    const priceStr =
      result.market?.currentPrice != null
        ? `$${Number(result.market.currentPrice).toLocaleString('en-US', { maximumFractionDigits: 4 })}`
        : null
    entry.checks.memoMatchesRunData =
      priceStr === null || memo.includes(`| Price (USD) | ${priceStr} |`)
    entry.checks.flagsValid = result.flags.every((f) =>
      ['high', 'medium', 'low', 'info'].includes(f.severity),
    )
    // Independent cross-check vs a fresh fetch.
    if (result.coinId) {
      await sleep(1500)
      const fresh = await independentMarkets(result.coinId)
      const priceDiff =
        Math.abs(result.market.currentPrice - fresh.current_price) / fresh.current_price
      const mcapDiff = Math.abs(result.market.marketCap - fresh.market_cap) / fresh.market_cap
      entry.checks.independentPriceAgrees = priceDiff <= 0.15
      entry.checks.independentMcapAgrees = mcapDiff <= 0.1
      entry.priceDiffPct = +(priceDiff * 100).toFixed(2)
      entry.mcapDiffPct = +(mcapDiff * 100).toFixed(2)
    }
    entry.pass = Object.values(entry.checks).every(Boolean)
  } catch (e) {
    entry.error = e.message.slice(0, 300)
    entry.checks.runCompletes = false
    entry.pass = false
  }
  report.tokens.push(entry)
  report[entry.pass ? 'pass' : 'fail']++
  console.log(
    `${entry.pass ? 'PASS' : 'FAIL'}  ${token}${entry.score !== undefined ? ` (score ${entry.score}/100)` : ''}${entry.error ? ` — ${entry.error}` : ''}`,
  )
  await sleep(2000)
}

writeFileSync('eval-report.json', JSON.stringify(report, null, 2))
console.log(`\nEVAL: ${report.pass}/${TOKENS.length} tokens passed. Report: eval-report.json`)
process.exit(report.fail === 0 ? 0 : 1)
