// LIVE test: runs the real Mastra workflow against the live CoinGecko API.
// Slow (~30s) and network-dependent — excluded from the default `npm test`
// run; run explicitly with `npm run test:live`.
import { describe, expect, it } from 'vitest'
import { runDueDiligence } from '../src/lib/agent'

describe('Mastra workflow (live)', () => {
  it('investigates SOL end-to-end and every number has a source', async () => {
    const logs: string[] = []
    const { result, trace } = await runDueDiligence('SOL', (e) => logs.push(e.step))
    expect(result.name).toBe('Solana')
    expect(result.symbol).toBe('SOL')
    expect(result.score).toBeGreaterThanOrEqual(0)
    expect(result.score).toBeLessThanOrEqual(100)
    expect(result.market?.currentPrice).toBeGreaterThan(0)
    expect(result.market?.marketCap).toBeGreaterThan(1e9)
    expect(result.sources.length).toBeGreaterThanOrEqual(10)
    expect(result.sources.every((s) => s.endpoint && s.fetchedAt)).toBe(true)
    expect(result.narrative.length).toBeGreaterThan(2)
    expect(trace.steps.length).toBeGreaterThanOrEqual(5)
    expect(trace.steps.every((s) => s.status !== 'error' || s.name === 'fetch-onchain')).toBe(true)
    expect(logs.length).toBeGreaterThan(5)
  }, 180_000)
})
