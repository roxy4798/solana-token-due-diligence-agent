// Solana onchain data — two sources, in priority order:
//
// 1. CoinGecko onchain endpoints, via the official SDK
//    (client.onchain.networks.tokens.info.get / .getAddress with
//    network='solana'). These give token info (incl. mint/freeze authority
//    and holder distribution, Beta), market data and top pools. They REQUIRE
//    a Demo/Pro key: verified live 2026-12-10, keyless calls return 401.
//    Used only when VITE_COINGECKO_API_KEY is set.
// 2. GeckoTerminal public API (api.geckoterminal.com/api/v2) — CoinGecko's
//    own onchain/DEX product, same data family, NO key required (verified
//    live 200). Used keyless and as a cross-check. The CoinGecko Agent Skill
//    prescribes exactly this fallback.
//
// Both paths are Zod-validated. If both fail, the step reports honestly
// instead of inventing numbers.

import { coingeckoApiKeyConfigured, getClient } from './coingecko'
import { toNum } from './format'
import type { OnchainData, PoolInfo } from './types'
import {
  cgTokenDataSchema,
  cgTokenInfoSchema,
  gtInfoSchema,
  gtPoolSchema,
  gtTokenSchema,
} from './validate'

const GT_BASE = 'https://api.geckoterminal.com/api/v2'

async function gtFetch<T>(path: string, schema: { parse: (v: unknown) => T }): Promise<T> {
  const res = await fetch(`${GT_BASE}${path}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 429)
    throw new Error('GeckoTerminal rate limit (429) — wait a minute and retry.')
  if (!res.ok) throw new Error(`GeckoTerminal ${path} failed: HTTP ${res.status}`)
  return schema.parse(await res.json())
}

async function fetchGtPools(poolIds: string[]): Promise<PoolInfo[]> {
  const out: PoolInfo[] = []
  for (const id of poolIds.slice(0, 3)) {
    const poolAddr = id.replace(/^solana_/, '')
    try {
      const p = await gtFetch(`/networks/solana/pools/${poolAddr}`, gtPoolSchema)
      const a = p.data.attributes
      const dex = p.data.relationships?.dex?.data?.id ?? 'unknown DEX'
      const txns = a.transactions?.h24
      out.push({
        address: a.address,
        dex,
        pair: a.name,
        priceUsd: toNum(a.base_token_price_usd),
        liquidityUsd: toNum(a.reserve_in_usd),
        volume24h: toNum(a.volume_usd?.h24),
        txns24h: txns ? (txns.buys ?? 0) + (txns.sells ?? 0) : null,
        poolCreatedAt: a.pool_created_at ?? null,
      })
    } catch {
      // One bad pool must not kill the whole onchain step.
    }
    await new Promise((r) => setTimeout(r, 350))
  }
  return out
}

export interface OnchainExtra {
  mintAuthority: string | null
  freezeAuthority: string | null
  authorityKnown: boolean
  top10SharePct: number | null
  holderCount: number | null
  holdersKnown: boolean
  gtScore: number | null
}

/** Fetch Solana onchain data for a mint address. Returns data + extras. */
export async function fetchOnchain(address: string): Promise<{
  onchain: OnchainData
  extra: OnchainExtra
}> {
  const fetchedAt = new Date().toISOString()
  const extra: OnchainExtra = {
    mintAuthority: null,
    freezeAuthority: null,
    authorityKnown: false,
    top10SharePct: null,
    holderCount: null,
    holdersKnown: false,
    gtScore: null,
  }

  // Path 1: CoinGecko onchain via SDK (only with a key).
  if (coingeckoApiKeyConfigured()) {
    try {
      const client = getClient()
      const [info, token] = await Promise.all([
        client.onchain.networks.tokens.info.get(address, { network: 'solana' }),
        client.onchain.networks.tokens.getAddress(address, {
          network: 'solana',
          include: 'top_pools',
        }),
      ])
      const infoParsed = cgTokenInfoSchema.parse(info)
      const tokenParsed = cgTokenDataSchema.parse(token)
      const ia = infoParsed.data.attributes
      const ta = tokenParsed.data.attributes
      extra.mintAuthority = ia.mint_authority ?? null
      extra.freezeAuthority = ia.freeze_authority ?? null
      extra.authorityKnown = true
      const dist = ia.holders?.distribution_percentage
      if (dist && typeof dist.top_10 === 'number') {
        extra.top10SharePct = dist.top_10
        extra.holdersKnown = true
      }
      if (typeof ia.holders?.count === 'number') extra.holderCount = ia.holders.count
      extra.gtScore = typeof ia.gt_score === 'number' ? ia.gt_score : null
      const poolIds = tokenParsed.data.relationships?.top_pools?.data.map((d) => d.id) ?? []
      const pools = await fetchGtPools(poolIds)
      return {
        onchain: {
          available: true,
          source: 'coingecko-onchain',
          priceUsd: toNum(ta.price_usd),
          fdvUsd: toNum(ta.fdv_usd),
          marketCapUsd: toNum(ta.market_cap_usd),
          volume24h: toNum(ta.volume_usd?.h24),
          totalSupply: toNum(ta.total_supply),
          description: ia.description ?? null,
          websites: ia.websites ?? [],
          twitter: ia.twitter_handle ?? null,
          topPools: pools,
          fetchedAt,
        },
        extra,
      }
    } catch (err) {
      // Fall through to GeckoTerminal; the step records the miss in the log.
      // eslint-disable-next-line no-console
      console.warn(
        '[due-diligence-agent] CoinGecko onchain failed, falling back to GeckoTerminal:',
        err,
      )
    }
  }

  // Path 2: GeckoTerminal (keyless).
  const token = await gtFetch(`/networks/solana/tokens/${address}?include=top_pools`, gtTokenSchema)
  const a = token.data.attributes
  let description: string | null = null
  let websites: string[] = []
  let twitter: string | null = null
  try {
    const info = await gtFetch(`/networks/solana/tokens/${address}/info`, gtInfoSchema)
    description = info.data.attributes.description ?? null
    websites = info.data.attributes.websites ?? []
    twitter = info.data.attributes.twitter_handle ?? null
  } catch {
    // Info is nice-to-have; token + pools are the core.
  }
  const poolIds = token.data.relationships?.top_pools?.data.map((d) => d.id) ?? []
  const pools = await fetchGtPools(poolIds)
  return {
    onchain: {
      available: true,
      source: 'geckoterminal',
      priceUsd: toNum(a.price_usd),
      fdvUsd: toNum(a.fdv_usd),
      marketCapUsd: toNum(a.market_cap_usd),
      volume24h: toNum(a.volume_usd?.h24),
      totalSupply: toNum(a.normalized_total_supply ?? a.total_supply),
      description,
      websites,
      twitter,
      topPools: pools,
      fetchedAt,
    },
    extra,
  }
}
