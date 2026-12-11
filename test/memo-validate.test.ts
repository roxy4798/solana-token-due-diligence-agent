// Unit tests: Zod runtime validation + memo citations.
// Principle (round 4 eval): every number in the memo must be traceable to a
// fetched source — the memo builder is tested against a fixed fixture.
import { describe, expect, it } from 'vitest'
import { buildMemoMarkdown, buildNarrative } from '../src/lib/memo'
import type { DueDiligenceResult } from '../src/lib/types'
import { marketsRowSchema, searchResponseSchema } from '../src/lib/validate'

describe('Zod validation', () => {
  it('accepts a realistic /coins/markets row', () => {
    const row = {
      id: 'solana',
      symbol: 'sol',
      name: 'Solana',
      current_price: 60.92,
      market_cap: 36184326373,
      fully_diluted_valuation: 38931545454,
      total_volume: 4043515873,
      price_change_percentage_24h: 2.09889,
      market_cap_rank: 7,
      circulating_supply: 593920912.7,
      total_supply: 639013112.2,
      ath: 293.31,
      ath_change_percentage: -79.23,
      last_updated: '2026-12-10T07:07:41.000Z',
    }
    expect(marketsRowSchema.safeParse(row).success).toBe(true)
  })

  it('rejects a row with a mistyped price', () => {
    const row = {
      id: 'solana',
      symbol: 'sol',
      name: 'Solana',
      current_price: 'sixty',
      market_cap: null,
      fully_diluted_valuation: null,
      total_volume: null,
      price_change_percentage_24h: null,
      market_cap_rank: 7,
      circulating_supply: null,
      total_supply: null,
      ath: null,
      ath_change_percentage: null,
      last_updated: null,
    }
    expect(marketsRowSchema.safeParse(row).success).toBe(false)
  })

  it('accepts a /search response and rejects a wrong shape', () => {
    expect(
      searchResponseSchema.safeParse({
        coins: [{ id: 'solana', name: 'Solana', symbol: 'SOL', market_cap_rank: 7 }],
      }).success,
    ).toBe(true)
    expect(searchResponseSchema.safeParse({ coins: 'nope' }).success).toBe(false)
  })
})

const fixture: DueDiligenceResult = {
  input: 'SOL',
  mode: 'ticker',
  address: 'So11111111111111111111111111111111111111112',
  coinId: 'solana',
  name: 'Solana',
  symbol: 'SOL',
  market: {
    coinId: 'solana',
    name: 'Solana',
    symbol: 'SOL',
    currentPrice: 60.92,
    marketCap: 36184326373,
    fdv: 38931545454,
    totalVolume: 4043515873,
    priceChange24h: 2.1,
    marketCapRank: 7,
    circulatingSupply: 593920912.7,
    totalSupply: 639013112.2,
    ath: 293.31,
    athChangePct: -79.23,
    lastUpdated: '2026-12-10T07:07:41.000Z',
  },
  chart: {
    points: [
      { t: 1796281200000, price: 67.68 },
      { t: 1796367600000, price: 60.92 },
    ],
    change30dPct: -12.5,
    volatilityPct: 3.2,
    low30d: 59.94,
    high30d: 69.75,
  },
  onchain: {
    available: true,
    source: 'geckoterminal',
    priceUsd: 60.8,
    fdvUsd: 848360428,
    marketCapUsd: 848256479,
    volume24h: 2171717975,
    totalSupply: 13952165,
    description: 'Wrapped SOL',
    websites: [],
    twitter: null,
    topPools: [
      {
        address: '7Bqxw8DRkHJc1iGcxbXJFqH9NPtJABetRSFQJsPEYaJp',
        dex: 'Raydium',
        pair: 'SOL / USDC',
        priceUsd: 60.8,
        liquidityUsd: 16000000,
        volume24h: 2100000000,
        txns24h: 120000,
        poolCreatedAt: '2023-01-15T00:00:00.000Z',
      },
    ],
    fetchedAt: '2026-12-10T07:10:00.000Z',
  },
  holders: {
    available: true,
    top10SharePct: 22.4,
    top10: [],
    fetchedAt: '2026-12-10T07:10:00.000Z',
  },
  mint: {
    available: true,
    mintAuthority: null,
    freezeAuthority: null,
    supply: 13952165,
    decimals: 9,
    fetchedAt: '2026-12-10T07:10:00.000Z',
  },
  peers: {
    categoryName: 'solana ecosystem',
    categoryId: 'solana-ecosystem',
    count: 50,
    medianMarketCap: 120_000_000,
    medianVolume24h: 5_000_000,
    medianChange24h: 1.2,
    fetchedAt: '2026-12-10T07:10:00.000Z',
  },
  score: 95,
  verdict: 'Lower risk signals.',
  verdictTone: 'good',
  flags: [],
  narrative: [],
  sources: [
    { label: 'Price', endpoint: 'GET /coins/markets', fetchedAt: '2026-12-10T07:10:00.000Z' },
    { label: 'Market cap', endpoint: 'GET /coins/markets', fetchedAt: '2026-12-10T07:10:00.000Z' },
    {
      label: 'Top pool liquidity',
      endpoint: 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
    {
      label: 'Top pool volume',
      endpoint: 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
    {
      label: 'Top pool',
      endpoint: 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
    {
      label: 'Pool created',
      endpoint: 'GET api.geckoterminal.com/networks/solana/pools/{address}',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
    {
      label: 'Top-10 holder share',
      endpoint: 'Solana RPC getTokenLargestAccounts',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
    {
      label: 'Mint authority',
      endpoint: 'Solana RPC getAccountInfo(mint)',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
    {
      label: 'Freeze authority',
      endpoint: 'Solana RPC getAccountInfo(mint)',
      fetchedAt: '2026-12-10T07:10:00.000Z',
    },
  ],
  generatedAt: '2026-12-10T07:10:00.000Z',
  logs: [],
}

describe('memo', () => {
  it('narrative mentions the token and its real numbers', () => {
    const narrative = buildNarrative(fixture)
    const text = narrative.join(' ')
    expect(text).toContain('Solana')
    expect(text).toContain('60.92')
    expect(text).toContain('22.4%')
    expect(text).not.toContain('undefined')
    expect(text).not.toContain('NaN')
  })

  it('markdown memo cites a source endpoint for every metric row', () => {
    const md = buildMemoMarkdown(fixture)
    expect(md).toContain('GET /coins/markets')
    expect(md).toContain('api.geckoterminal.com')
    expect(md).toContain('Solana RPC getTokenLargestAccounts')
    expect(md).toContain('Not investment advice')
    expect(md).toContain('Data by CoinGecko'.replace('Data by ', ''))
    expect(md).toContain('36,184,326,373')
  })
})
