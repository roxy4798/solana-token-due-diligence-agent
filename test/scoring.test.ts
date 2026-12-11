// Unit tests for the deterministic scoring rules (pure functions).
import { describe, expect, it } from 'vitest'
import type { ScoreInputs } from '../src/lib/scoring'
import { scoreToken } from '../src/lib/scoring'

const base: ScoreInputs = {
  mintAuthority: null,
  freezeAuthority: null,
  mintAuthorityKnown: true,
  freezeAuthorityKnown: true,
  top10SharePct: 12,
  holdersKnown: true,
  topPoolLiquidityUsd: 5_000_000,
  poolAgeDays: 400,
  priceChange24h: 2,
  volumeToMcap: 0.1,
  fdvToMcap: 1.1,
  change30dPct: 5,
  athDrawdownPct: -40,
}

const src = (label: string) => ({ label, endpoint: 'test', fetchedAt: '2026-12-10T00:00:00.000Z' })

describe('scoreToken', () => {
  it('scores a clean token near 100 with a good verdict', () => {
    const r = scoreToken(base, src)
    expect(r.score).toBe(100)
    expect(r.verdictTone).toBe('good')
  })

  it('deducts 25 for an active mint authority', () => {
    const r = scoreToken({ ...base, mintAuthority: 'Abc123' }, src)
    expect(r.score).toBe(75)
    expect(r.flags.some((f) => f.title.includes('Mint authority'))).toBe(true)
  })

  it('deducts 15 for an active freeze authority', () => {
    const r = scoreToken({ ...base, freezeAuthority: 'Xyz789' }, src)
    expect(r.score).toBe(85)
  })

  it('deducts 20 when top-10 holders own more than 50%', () => {
    const r = scoreToken({ ...base, top10SharePct: 61.5 }, src)
    expect(r.score).toBe(80)
    expect(r.flags.some((f) => f.severity === 'high')).toBe(true)
  })

  it('deducts for thin liquidity and young pools', () => {
    const r = scoreToken({ ...base, topPoolLiquidityUsd: 20_000, poolAgeDays: 3 }, src)
    expect(r.score).toBe(100 - 20 - 15)
  })

  it('clamps at 0 and reports elevated risk for the worst case', () => {
    const r = scoreToken(
      {
        ...base,
        mintAuthority: 'A',
        freezeAuthority: 'B',
        top10SharePct: 90,
        topPoolLiquidityUsd: 1000,
        poolAgeDays: 1,
        priceChange24h: -40,
        volumeToMcap: 0.001,
        fdvToMcap: 20,
        change30dPct: -80,
        athDrawdownPct: -99,
      },
      src,
    )
    expect(r.score).toBe(0)
    expect(r.verdictTone).toBe('bad')
  })

  it('flags unknown holder concentration as info, not a deduction', () => {
    const r = scoreToken({ ...base, top10SharePct: null, holdersKnown: false }, src)
    expect(r.score).toBe(100)
    expect(r.flags.some((f) => f.title.includes('unknown'))).toBe(true)
  })
})
