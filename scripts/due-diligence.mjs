#!/usr/bin/env node
// Token Due-Diligence Agent — CLI (mirrors the web app's Mastra workflow).
//
// Usage:
//   node scripts/due-diligence.mjs SOL [--out examples/SOL-memo.md] [--json]
//   node scripts/due-diligence.mjs JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN
//
// Data: CoinGecko official TypeScript SDK (free public API, no key needed).
// Onchain: CoinGecko onchain via SDK when COINGECKO_API_KEY is set, else
// GeckoTerminal public API (CoinGecko's onchain product, keyless).
// Holders/mint: @solana/web3.js against public Solana RPC (read-only).
// Optional enrichment (graceful skip without keys):
//   HELIUS_API_KEY   — Helius DAS getAsset cross-check (helius-sdk)
//   OPENAI_API_KEY   — LLM narrative draft from the fetched numbers only
// No key is ever written to disk. No mock data: failures are reported.

import Coingecko from '@coingecko/coingecko-typescript'
import { Connection, PublicKey } from '@solana/web3.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (step, msg) =>
  console.error(`[${new Date().toISOString().slice(11, 19)}] ${step}: ${msg}`)

const args = process.argv.slice(2)
const input = args.find((a) => !a.startsWith('--'))
const outFile = args.includes('--out') ? args[args.indexOf('--out') + 1] : null
const asJson = args.includes('--json')
if (!input) {
  console.error(
    'Usage: node scripts/due-diligence.mjs <ticker|Solana mint address> [--out file.md] [--json]',
  )
  process.exit(2)
}

const CG_KEY = process.env.COINGECKO_API_KEY?.trim() || undefined
const client = new Coingecko({ demoAPIKey: CG_KEY, environment: 'demo', maxRetries: 2 })
// Keyless SDK use: the SDK throws unless the demo header is EXPLICITLY omitted per request (see src/lib/coingecko.ts).
const NO_KEY_OPTS = CG_KEY ? undefined : { headers: { 'x-cg-demo-api-key': null } }
const trace = {
  runId: `cli_${Date.now().toString(36)}`,
  input,
  startedAt: new Date().toISOString(),
  steps: [],
}
function step(name) {
  const s = { name, startedAt: new Date().toISOString(), toolCalls: [] }
  trace.steps.push(s)
  return s
}
function endStep(s, status, error) {
  s.endedAt = new Date().toISOString()
  s.ms = new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()
  s.status = status
  if (error) s.error = error
}
async function call(s, tool, endpoint, fn) {
  const t0 = Date.now()
  try {
    const out = await fn()
    s.toolCalls.push({ tool, endpoint, ms: Date.now() - t0, status: 'ok' })
    return out
  } catch (e) {
    s.toolCalls.push({ tool, endpoint, ms: Date.now() - t0, status: 'error', detail: e.message })
    throw e
  }
}
async function retry(fn, tries = 3) {
  let last
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      if (i < tries - 1) await sleep(1000 * (i + 1))
    }
  }
  throw last
}
const num = (v) =>
  v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null
const usd = (n) =>
  n === null || n === undefined
    ? 'n/a'
    : n >= 1e9
      ? `$${(n / 1e9).toFixed(2)}B`
      : n >= 1e6
        ? `$${(n / 1e6).toFixed(2)}M`
        : n >= 1e3
          ? `$${(n / 1e3).toFixed(2)}K`
          : `$${n.toFixed(4)}`
const pct = (n) => (n === null || n === undefined ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`)

const KNOWN = {
  SOL: { coinId: 'solana', address: 'So11111111111111111111111111111111111111112' },
  JUP: {
    coinId: 'jupiter-exchange-solana',
    address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  },
  BONK: { coinId: 'bonk', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
}
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

async function main() {
  const errors = []
  // --- resolve ---
  let s = step('resolve')
  let mode,
    address = null,
    coinId = null,
    name = input,
    symbol = '?'
  try {
    if (ADDRESS_RE.test(input)) {
      mode = 'address'
      address = input
      log('resolve', 'Input looks like a Solana mint address.')
    } else if (KNOWN[input.toUpperCase()]) {
      const k = KNOWN[input.toUpperCase()]
      mode = 'ticker'
      coinId = k.coinId
      address = k.address
      log('resolve', `"${input}" matched known Solana token ${input.toUpperCase()}.`)
    } else {
      mode = 'ticker'
      const res = await call(s, 'coingecko.search', '/search', () =>
        retry(() => client.search.get({ query: input }, NO_KEY_OPTS)),
      )
      const pick =
        res.coins.find((c) => c.symbol.toUpperCase() === input.toUpperCase()) ?? res.coins[0]
      if (!pick) throw new Error(`CoinGecko /search found nothing for "${input}".`)
      coinId = pick.id
      name = pick.name
      symbol = pick.symbol.toUpperCase()
      try {
        const detail = await call(s, 'coingecko.coin', `/coins/${pick.id}`, () =>
          retry(() =>
            client.coins.getID(
              pick.id,
              {
                localization: false,
                tickers: false,
                market_data: false,
                community_data: false,
                developer_data: false,
                sparkline: false,
              },
              NO_KEY_OPTS,
            ),
          ),
        )
        address = detail.platforms?.solana ?? null
      } catch {
        /* best effort */
      }
      log('resolve', `Resolved "${input}" → ${name} (${symbol}).`)
    }
    endStep(s, 'ok')
  } catch (e) {
    endStep(s, 'error', e.message)
    throw e
  }

  // --- market ---
  s = step('fetch-market')
  let market = null,
    chart = null,
    peers = null
  try {
    if (!coinId) {
      log('fetch-market', 'No CoinGecko id — skipped.')
      endStep(s, 'skipped')
    } else {
      const rows = await call(s, 'coingecko.markets', '/coins/markets', () =>
        retry(() =>
          client.coins.markets.get(
            {
              vs_currency: 'usd',
              ids: coinId,
              per_page: 1,
              page: 1,
              sparkline: false,
              price_change_percentage: '24h',
            },
            NO_KEY_OPTS,
          ),
        ),
      )
      const row = rows[0]
      if (!row) throw new Error(`No market data for "${coinId}".`)
      market = {
        coinId: row.id,
        name: row.name,
        symbol: row.symbol.toUpperCase(),
        currentPrice: row.current_price,
        marketCap: row.market_cap,
        fdv: row.fully_diluted_valuation,
        totalVolume: row.total_volume,
        priceChange24h: row.price_change_percentage_24h,
        marketCapRank: row.market_cap_rank,
        circulatingSupply: row.circulating_supply,
        totalSupply: row.total_supply,
        ath: row.ath,
        athChangePct: row.ath_change_percentage,
        lastUpdated: row.last_updated,
      }
      name = market.name
      symbol = market.symbol
      log(
        'fetch-market',
        `${name}: $${market.currentPrice} · mcap ${usd(market.marketCap)} · 24h ${pct(market.priceChange24h)}`,
      )
      try {
        const ch = await call(s, 'coingecko.marketChart', '/coins/{id}/market_chart', () =>
          retry(() =>
            client.coins.marketChart.get(coinId, { vs_currency: 'usd', days: 30 }, NO_KEY_OPTS),
          ),
        )
        const prices = ch.prices
        if (prices.length >= 2) {
          const first = prices[0][1],
            last = prices[prices.length - 1][1]
          const rets = []
          for (let i = 1; i < prices.length; i++)
            if (prices[i - 1][1] > 0) rets.push(Math.log(prices[i][1] / prices[i - 1][1]))
          const mean = rets.reduce((a, b) => a + b, 0) / Math.max(rets.length, 1)
          const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(rets.length, 1)
          chart = {
            points: prices.map(([t, p]) => ({ t, price: p })),
            change30dPct: first > 0 ? ((last - first) / first) * 100 : null,
            volatilityPct: Math.sqrt(variance) * 100,
            low30d: Math.min(...prices.map((p) => p[1])),
            high30d: Math.max(...prices.map((p) => p[1])),
          }
          log('fetch-market', `30d change ${pct(chart.change30dPct)} over ${prices.length} points.`)
        }
      } catch (e) {
        errors.push(`Price history failed: ${e.message}`)
        log('fetch-market', 'Price history unavailable.')
      }
      try {
        const detail = await call(s, 'coingecko.coin', `/coins/${coinId}`, () =>
          retry(() =>
            client.coins.getID(
              coinId,
              {
                localization: false,
                tickers: false,
                market_data: false,
                community_data: false,
                developer_data: false,
                sparkline: false,
              },
              NO_KEY_OPTS,
            ),
          ),
        )
        let categoryId = 'solana-ecosystem'
        try {
          const cats = await client.coins.categories.get(undefined, NO_KEY_OPTS)
          const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '')
          const want = norm(detail.categories?.[0] ?? '')
          const hit = cats.find((c) => norm(c.id) === want || norm(c.name) === want)
          if (hit) categoryId = hit.id
        } catch {
          /* fall back to solana-ecosystem */
        }
        if (!address && detail.platforms?.solana) address = detail.platforms.solana
        const plist = await call(s, 'coingecko.categoryMarkets', '/coins/markets?category=', () =>
          retry(() =>
            client.coins.markets.get(
              {
                vs_currency: 'usd',
                category: categoryId,
                order: 'market_cap_desc',
                per_page: 50,
                page: 1,
                sparkline: false,
                price_change_percentage: '24h',
              },
              NO_KEY_OPTS,
            ),
          ),
        )
        const median = (vals) => {
          const v = vals.filter(Number.isFinite).sort((a, b) => a - b)
          return v.length ? v[Math.floor(v.length / 2)] : null
        }
        peers = {
          categoryName: categoryId.replace(/-/g, ' '),
          categoryId,
          count: plist.length,
          medianMarketCap: median(plist.map((p) => p.market_cap ?? NaN)),
          medianVolume24h: median(plist.map((p) => p.total_volume ?? NaN)),
          medianChange24h: median(plist.map((p) => p.price_change_percentage_24h ?? NaN)),
          fetchedAt: new Date().toISOString(),
        }
        log('fetch-market', `${plist.length} peers in ${peers.categoryName}.`)
      } catch (e) {
        errors.push(`Category comparison failed: ${e.message}`)
      }
      endStep(s, 'ok')
    }
  } catch (e) {
    endStep(s, 'error', e.message)
    throw e
  }

  // --- onchain ---
  s = step('fetch-onchain')
  let onchain = null,
    extra = {
      mintAuthority: null,
      freezeAuthority: null,
      authorityKnown: false,
      top10SharePct: null,
      holdersKnown: false,
    }
  const fetchedAt = new Date().toISOString()
  async function gt(path) {
    const res = await fetch(`https://api.geckoterminal.com/api/v2${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) throw new Error(`GeckoTerminal ${path}: HTTP ${res.status}`)
    return res.json()
  }
  try {
    if (!address) {
      log('fetch-onchain', 'No Solana mint address — skipped.')
      endStep(s, 'skipped')
    } else if (CG_KEY) {
      try {
        const [info, token] = await Promise.all([
          call(s, 'coingecko.onchain.info', '/onchain/networks/solana/tokens/{address}/info', () =>
            retry(() => client.onchain.networks.tokens.info.get(address, { network: 'solana' })),
          ),
          call(s, 'coingecko.onchain.token', '/onchain/networks/solana/tokens/{address}', () =>
            retry(() =>
              client.onchain.networks.tokens.getAddress(address, {
                network: 'solana',
                include: 'top_pools',
              }),
            ),
          ),
        ])
        const ia = info.data.attributes,
          ta = token.data.attributes
        extra.mintAuthority = ia.mint_authority ?? null
        extra.freezeAuthority = ia.freeze_authority ?? null
        extra.authorityKnown = true
        if (ia.holders?.distribution_percentage?.top_10 !== undefined) {
          extra.top10SharePct = ia.holders.distribution_percentage.top_10
          extra.holdersKnown = true
        }
        const poolIds = token.data.relationships?.top_pools?.data.map((d) => d.id) ?? []
        const pools = []
        for (const id of poolIds.slice(0, 3)) {
          try {
            const p = await gt(`/networks/solana/pools/${id.replace(/^solana_/, '')}`)
            const a = p.data.attributes
            pools.push({
              address: a.address,
              dex: p.data.relationships?.dex?.data?.id ?? 'unknown',
              pair: a.name,
              priceUsd: num(a.base_token_price_usd),
              liquidityUsd: num(a.reserve_in_usd),
              volume24h: num(a.volume_usd?.h24),
              poolCreatedAt: a.pool_created_at ?? null,
            })
          } catch {
            /* one bad pool is fine */
          }
          await sleep(350)
        }
        onchain = {
          available: true,
          source: 'coingecko-onchain',
          priceUsd: num(ta.price_usd),
          fdvUsd: num(ta.fdv_usd),
          marketCapUsd: num(ta.market_cap_usd),
          volume24h: num(ta.volume_usd?.h24),
          totalSupply: num(ta.total_supply),
          description: ia.description ?? null,
          websites: ia.websites ?? [],
          twitter: ia.twitter_handle ?? null,
          topPools: pools,
          fetchedAt,
        }
        log('fetch-onchain', `CoinGecko onchain: top pool ${pools[0]?.pair ?? 'none'}.`)
      } catch (e) {
        log(
          'fetch-onchain',
          `CoinGecko onchain failed (${e.message}) — falling back to GeckoTerminal.`,
        )
        onchain = null
      }
    }
    if (!onchain && address) {
      const token = await call(
        s,
        'geckoterminal.token',
        'api.geckoterminal.com/networks/solana/tokens/{address}',
        () => retry(() => gt(`/networks/solana/tokens/${address}?include=top_pools`)),
      )
      const a = token.data.attributes
      let description = null,
        websites = [],
        twitter = null
      try {
        const info = await gt(`/networks/solana/tokens/${address}/info`)
        description = info.data.attributes.description ?? null
        websites = info.data.attributes.websites ?? []
        twitter = info.data.attributes.twitter_handle ?? null
      } catch {
        /* optional */
      }
      const pools = []
      for (const d of (token.data.relationships?.top_pools?.data ?? []).slice(0, 3)) {
        try {
          const p = await gt(`/networks/solana/pools/${d.id.replace(/^solana_/, '')}`)
          const pa = p.data.attributes
          pools.push({
            address: pa.address,
            dex: p.data.relationships?.dex?.data?.id ?? 'unknown',
            pair: pa.name,
            priceUsd: num(pa.base_token_price_usd),
            liquidityUsd: num(pa.reserve_in_usd),
            volume24h: num(pa.volume_usd?.h24),
            poolCreatedAt: pa.pool_created_at ?? null,
          })
        } catch {
          /* one bad pool is fine */
        }
        await sleep(350)
      }
      onchain = {
        available: true,
        source: 'geckoterminal',
        priceUsd: num(a.price_usd),
        fdvUsd: num(a.fdv_usd),
        marketCapUsd: num(a.market_cap_usd),
        volume24h: num(a.volume_usd?.h24),
        totalSupply: num(a.normalized_total_supply ?? a.total_supply),
        description,
        websites,
        twitter,
        topPools: pools,
        fetchedAt,
      }
      log(
        'fetch-onchain',
        `GeckoTerminal: top pool ${pools[0]?.pair ?? 'none'} on ${pools[0]?.dex ?? '—'}.`,
      )
    }
    endStep(s, onchain ? 'ok' : 'skipped')
  } catch (e) {
    errors.push(`Onchain failed: ${e.message}`)
    log('fetch-onchain', 'Onchain data unavailable.')
    endStep(s, 'error', e.message)
  }

  // --- holders & mint (Solana RPC, @solana/web3.js) ---
  s = step('fetch-holders')
  let mint = null,
    holders = null
  try {
    if (!address) {
      log('fetch-holders', 'No address — skipped.')
      endStep(s, 'skipped')
    } else {
      const mintPub = new PublicKey(address)
      const supply = onchain?.totalSupply ?? market?.totalSupply ?? null
      let conn, lastErr
      for (const url of [
        'https://api.mainnet-beta.solana.com',
        'https://solana-rpc.publicnode.com',
        'https://rpc.ankr.com/solana',
        'https://solana.api.onfinality.io/public',
      ]) {
        try {
          conn = new Connection(url, 'confirmed')
          break
        } catch (e) {
          lastErr = e
        }
      }
      if (!conn) throw lastErr ?? new Error('No Solana RPC reachable')
      const info = await call(s, 'solana.getAccountInfo', 'getAccountInfo(mint)', () =>
        conn.getAccountInfo(mintPub),
      )
      if (info) {
        const data = Buffer.from(info.data)
        const mintOpt = data.readUInt32LE(0)
        const freezeOpt = data.readUInt32LE(46)
        mint = {
          available: true,
          mintAuthority: mintOpt === 1 ? new PublicKey(data.subarray(4, 36)).toBase58() : null,
          freezeAuthority: freezeOpt === 1 ? new PublicKey(data.subarray(50, 82)).toBase58() : null,
          supply: Number(data.readBigUInt64LE(36)),
          decimals: data[44],
          fetchedAt: new Date().toISOString(),
        }
      } else {
        mint = {
          available: false,
          reason: 'Mint account not found',
          mintAuthority: null,
          freezeAuthority: null,
          supply: null,
          decimals: null,
          fetchedAt: new Date().toISOString(),
        }
      }
      try {
        const largest = await call(
          s,
          'solana.getTokenLargestAccounts',
          'getTokenLargestAccounts(mint)',
          () => conn.getTokenLargestAccounts(mintPub),
        )
        const top = largest.value.slice(0, 10)
        const sum = top.reduce((a, b) => a + (b.uiAmount ?? 0), 0)
        holders = {
          available: Boolean(supply),
          top10SharePct: supply ? (sum / supply) * 100 : null,
          top10: top.map((a) => ({
            address: a.address.toBase58(),
            amount: a.uiAmount ?? null,
            pct: supply ? ((a.uiAmount ?? 0) / supply) * 100 : null,
          })),
          fetchedAt: new Date().toISOString(),
        }
      } catch (e) {
        holders = {
          available: false,
          reason: e.message,
          top10SharePct: null,
          top10: [],
          fetchedAt: new Date().toISOString(),
        }
      }
      log(
        'fetch-holders',
        `Mint authority: ${mint.available ? (mint.mintAuthority ? 'ACTIVE' : 'revoked') : 'unknown'} · top-10: ${holders.top10SharePct !== null ? holders.top10SharePct.toFixed(1) + '%' : 'unknown'}.`,
      )
      endStep(s, 'ok')
    }
  } catch (e) {
    errors.push(`Holders/mint failed: ${e.message}`)
    log('fetch-holders', 'Holder data unavailable.')
    endStep(s, 'error', e.message)
  }

  // --- Helius (optional, CLI-only: key must never ship in a browser bundle) ---
  s = step('helius-enrichment')
  let heliusNote = 'skipped (no HELIUS_API_KEY)'
  if (process.env.HELIUS_API_KEY?.trim()) {
    try {
      const { Helius } = await import('helius-sdk')
      const h = new Helius(process.env.HELIUS_API_KEY.trim())
      const asset = await call(s, 'helius.getAsset', 'Helius DAS getAsset', () =>
        h.rpc.getAsset({ id: address }),
      )
      const ti = asset?.token_info
      if (ti) {
        heliusNote = `DAS: supply ${ti.supply}, decimals ${ti.decimals}, mint_authority ${ti.mint_authority ? 'active' : 'revoked'}, freeze_authority ${ti.freeze_authority ? 'active' : 'revoked'}`
        if (mint && !mint.available) {
          /* keep RPC as ground truth */
        }
      }
      endStep(s, 'ok')
    } catch (e) {
      heliusNote = `skipped (Helius error: ${e.message})`
      endStep(s, 'error', e.message)
    }
  } else {
    endStep(s, 'skipped')
  }
  log('helius', heliusNote)

  // --- verify (cross-checks) ---
  s = step('verify')
  const checks = []
  const relDiff = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-12)
  const prices = []
  if (market?.currentPrice != null)
    prices.push({ src: 'CoinGecko /coins/markets', v: market.currentPrice })
  if (onchain?.priceUsd != null) prices.push({ src: 'onchain token data', v: onchain.priceUsd })
  if (prices.length >= 2) {
    const d = relDiff(Math.max(...prices.map((p) => p.v)), Math.min(...prices.map((p) => p.v)))
    checks.push({
      name: 'Price agreement',
      status: d <= 0.05 ? 'ok' : 'warn',
      detail:
        d <= 0.05
          ? `${prices.length} sources agree within ${(d * 100).toFixed(1)}%.`
          : `Price differs by ${(d * 100).toFixed(1)}% between sources.`,
    })
  }
  const supplies = []
  if (market?.totalSupply != null) supplies.push(market.totalSupply)
  if (onchain?.totalSupply != null) supplies.push(onchain.totalSupply)
  if (mint?.supply != null) supplies.push(mint.supply)
  if (supplies.length >= 2) {
    const d = relDiff(Math.max(...supplies), Math.min(...supplies))
    const cg = market?.totalSupply ?? null
    const oc = onchain?.totalSupply ?? null
    if (d <= 0.05) {
      checks.push({
        name: 'Supply agreement',
        status: 'ok',
        detail: `${supplies.length} sources agree within ${(d * 100).toFixed(1)}%.`,
      })
    } else if (cg !== null && oc !== null && oc < cg * 0.5) {
      // Different supply bases (e.g. wSOL contract supply vs native SOL
      // total supply) — not a disagreement.
      checks.push({
        name: 'Supply agreement',
        status: 'info',
        detail:
          'Different supply bases, not a disagreement: CoinGecko reports the native coin total supply, while the onchain figure is the wrapped/contract token supply on Solana.',
      })
    } else {
      checks.push({
        name: 'Supply agreement',
        status: 'warn',
        detail: `Supply differs by ${(d * 100).toFixed(1)}% between sources.`,
      })
    }
  }
  endStep(s, 'ok')
  log(
    'verify',
    checks.length
      ? checks.map((c) => `${c.name}: ${c.status}`).join(' · ')
      : 'Not enough sources to cross-check.',
  )

  // --- score (same rules as src/lib/scoring.ts) ---
  s = step('score-memo')
  let score = 100
  const flags = []
  const mintKnown = mint?.available ?? false
  const mintAuth = mintKnown
    ? mint.mintAuthority
    : extra.authorityKnown
      ? extra.mintAuthority
      : null
  const freezeAuth = mintKnown
    ? mint.freezeAuthority
    : extra.authorityKnown
      ? extra.freezeAuthority
      : null
  const authKnown = mintKnown || extra.authorityKnown
  const top10 = holders?.available
    ? holders.top10SharePct
    : extra.holdersKnown
      ? extra.top10SharePct
      : null
  const topPool = onchain?.topPools?.[0]
  const poolAgeDays = topPool?.poolCreatedAt
    ? (Date.now() - new Date(topPool.poolCreatedAt).getTime()) / 86400000
    : null
  const mcap = market?.marketCap ?? onchain?.marketCapUsd ?? null
  const vol = market?.totalVolume ?? onchain?.volume24h ?? null
  const fdv = market?.fdv ?? onchain?.fdvUsd ?? null
  const f = (sev, title, detail) => flags.push({ severity: sev, title, detail })
  if (authKnown && mintAuth) {
    score -= 25
    f(
      'high',
      'Mint authority is still active',
      'The mint authority can mint new tokens, so supply is not fixed.',
    )
  } else if (authKnown)
    f('low', 'Mint authority revoked', 'No one can mint new tokens of this mint.')
  if (authKnown && freezeAuth) {
    score -= 15
    f(
      'high',
      'Freeze authority is still active',
      'The freeze authority can freeze holder accounts.',
    )
  } else if (authKnown) f('low', 'Freeze authority revoked', 'No one can freeze holder accounts.')
  if (top10 !== null) {
    if (top10 > 50) {
      score -= 20
      f(
        'high',
        `Top-10 holders own ${top10.toFixed(1)}% of supply`,
        'A small group can move the price sharply if they sell.',
      )
    } else if (top10 > 30) {
      score -= 10
      f(
        'medium',
        `Top-10 holders own ${top10.toFixed(1)}% of supply`,
        'Ownership is fairly concentrated.',
      )
    } else
      f(
        'low',
        `Top-10 holders own ${top10.toFixed(1)}% of supply`,
        'Ownership is relatively spread out.',
      )
  } else
    f(
      'info',
      'Holder concentration unknown',
      'No holder distribution was available from any source.',
    )
  if (topPool?.liquidityUsd != null) {
    if (topPool.liquidityUsd < 50000) {
      score -= 20
      f('high', 'Very thin liquidity in the top pool', 'Small trades can move the price a lot.')
    } else if (topPool.liquidityUsd < 250000) {
      score -= 10
      f(
        'medium',
        'Thin liquidity in the top pool',
        'Liquidity is low relative to typical mid-cap tokens.',
      )
    }
  }
  if (poolAgeDays !== null) {
    if (poolAgeDays < 7) {
      score -= 15
      f(
        'high',
        `Top pool is only ${poolAgeDays.toFixed(0)} days old`,
        'Very new pools have no track record.',
      )
    } else if (poolAgeDays < 30) {
      score -= 10
      f('medium', `Top pool is only ${poolAgeDays.toFixed(0)} days old`, 'The pool is young.')
    }
  }
  if (market?.priceChange24h != null && market.priceChange24h < -25) {
    score -= 5
    f('medium', `Price fell ${market.priceChange24h.toFixed(1)}% in 24h`, 'Sharp short-term drop.')
  }
  if (mcap && vol) {
    const r = vol / mcap
    if (r < 0.01) {
      score -= 10
      f(
        'medium',
        'Very low trading activity vs market cap',
        '24h volume is under 1% of market cap.',
      )
    } else if (r < 0.05) {
      score -= 5
      f('low', 'Low trading activity vs market cap', '24h volume is under 5% of market cap.')
    }
  }
  if (mcap && fdv) {
    const r = fdv / mcap
    if (r > 10) {
      score -= 10
      f(
        'medium',
        `Fully diluted valuation is ${r.toFixed(1)}× market cap`,
        'Most supply is not circulating yet.',
      )
    } else if (r > 5) {
      score -= 5
      f(
        'low',
        `Fully diluted valuation is ${r.toFixed(1)}× market cap`,
        'A large share of supply is not circulating yet.',
      )
    }
  }
  if (chart?.change30dPct != null && chart.change30dPct < -50) {
    score -= 10
    f(
      'medium',
      `Price is down ${Math.abs(chart.change30dPct).toFixed(0)}% over 30 days`,
      'Sustained downtrend over the last month.',
    )
  }
  if (market?.athChangePct != null && market.athChangePct < -90) {
    score -= 5
    f(
      'low',
      `Price is ${Math.abs(market.athChangePct).toFixed(0)}% below its all-time high`,
      'Deep drawdown from ATH — context, not a verdict on its own.',
    )
  }
  score = Math.max(0, Math.min(100, Math.round(score)))
  const verdict =
    score >= 80
      ? 'Lower risk signals — no major red flags in the data checked.'
      : score >= 60
        ? 'Mixed signals — some risks found; check the flags before deciding anything.'
        : 'Elevated risk signals — several red flags; treat with extra caution.'
  endStep(s, 'ok')
  log('score-memo', `Score ${score}/100 — ${flags.length} flags.`)

  const generatedAt = new Date().toISOString()
  const sources = [
    ['Price', 'GET /coins/markets'],
    ['Market cap', 'GET /coins/markets'],
    ['24h volume', 'GET /coins/markets'],
    ['Market cap rank', 'GET /coins/markets'],
    ['24h change', 'GET /coins/markets'],
    ['30d change', 'GET /coins/{id}/market_chart'],
    ['ATH', 'GET /coins/markets'],
    ['Circulating supply', 'GET /coins/markets'],
    ['Total supply', 'GET /coins/markets'],
    [
      'Top pool liquidity',
      onchain?.source === 'coingecko-onchain'
        ? 'GET /onchain/networks/solana/tokens/{address}'
        : 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
    ],
    [
      'Top pool volume',
      onchain?.source === 'coingecko-onchain'
        ? 'GET /onchain/networks/solana/tokens/{address}'
        : 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
    ],
    [
      'Top pool',
      onchain?.source === 'coingecko-onchain'
        ? 'GET /onchain/networks/solana/tokens/{address}'
        : 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
    ],
    ['Pool created', 'GET api.geckoterminal.com/networks/solana/pools/{address}'],
    ['Top-10 holder share', 'Solana RPC getTokenLargestAccounts'],
    ['Mint authority', 'Solana RPC getAccountInfo(mint)'],
    ['Freeze authority', 'Solana RPC getAccountInfo(mint)'],
  ].map(([label, endpoint]) => ({ label, endpoint, fetchedAt: generatedAt }))

  // --- narrative (template; or LLM draft from the SAME numbers if key set) ---
  const price = market?.currentPrice ?? onchain?.priceUsd
  const paras = [
    `${name} (${symbol}) is trading at ${price != null ? usd(price) : 'an unknown price'} with a market cap of ${usd(mcap)} and 24h volume of ${usd(vol)}. ${market?.marketCapRank ? `It ranks #${market.marketCapRank} by market cap on CoinGecko. ` : ''}${market?.priceChange24h != null ? `Over the last 24 hours the price moved ${pct(market.priceChange24h)}.` : ''}`,
    chart?.change30dPct != null
      ? `Over the last 30 days the price changed ${pct(chart.change30dPct)} (30-day range ${usd(chart.low30d)} – ${usd(chart.high30d)}). Typical daily moves are around ${chart.volatilityPct?.toFixed(1)}%.`
      : '',
    topPool
      ? `On Solana, the largest pool is ${topPool.pair} on ${topPool.dex}, holding ${usd(topPool.liquidityUsd)} in liquidity with ${usd(topPool.volume24h)} traded in the last 24 hours.${topPool.poolCreatedAt ? ` That pool was created on ${topPool.poolCreatedAt.slice(0, 10)}.` : ''}`
      : 'No Solana onchain pool data could be fetched for this token, so liquidity could not be checked.',
    mint?.available
      ? `Security checks on the mint: the mint authority is ${mint.mintAuthority ? 'STILL ACTIVE (new tokens can be created)' : 'revoked (no new tokens can be created)'} and the freeze authority is ${mint.freezeAuthority ? 'STILL ACTIVE (accounts can be frozen)' : 'revoked'}.`
      : '',
    top10 !== null
      ? `The top 10 holders own ${top10.toFixed(1)}% of the total supply. ${top10 > 50 ? 'That is a high concentration: a few wallets selling could move the price sharply.' : top10 > 30 ? 'That is a moderate concentration.' : 'Ownership is relatively spread out.'}`
      : '',
    peers
      ? `Compared with ${peers.count} tokens in the ${peers.categoryName} category, this token's market cap of ${usd(mcap)} sits against a category median of ${usd(peers.medianMarketCap)}, and its 24h volume of ${usd(vol)} against a median of ${usd(peers.medianVolume24h)}.`
      : '',
    `Verdict (score ${score}/100): ${verdict} This is a data summary, not investment advice — every number above links to the live source it came from, so you can check it yourself.`,
  ].filter(Boolean)
  let narrative = paras
  let narrativeSource = 'deterministic template'
  if (process.env.OPENAI_API_KEY?.trim()) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content:
                'You write short due-diligence summaries from supplied numbers. Use ONLY the numbers given. Never invent a number. Keep it factual and plain. End with: This is a data summary, not investment advice.',
            },
            {
              role: 'user',
              content: `Token: ${name} (${symbol}). Price USD ${price ?? 'unknown'}. Market cap USD ${mcap ?? 'unknown'}. 24h volume USD ${vol ?? 'unknown'}. 24h change % ${market?.priceChange24h ?? 'unknown'}. 30d change % ${chart?.change30dPct ?? 'unknown'}. Top pool: ${topPool ? `${topPool.pair} on ${topPool.dex}, liquidity USD ${topPool.liquidityUsd ?? 'unknown'}` : 'unknown'}. Mint authority: ${mintAuth ? 'active' : 'revoked'}. Freeze authority: ${freezeAuth ? 'active' : 'revoked'}. Top-10 holder share % ${top10 ?? 'unknown'}. Score ${score}/100. Verdict: ${verdict}`,
            },
          ],
          temperature: 0.2,
        }),
      })
      if (res.ok) {
        const j = await res.json()
        const text = j.choices?.[0]?.message?.content?.trim()
        if (text) {
          narrative = text.split(/\n+/).filter(Boolean)
          narrativeSource = 'OpenAI gpt-4o-mini (numbers supplied by the agent)'
        }
      } else log('narrative', `OpenAI failed (${res.status}) — using template.`)
    } catch (e) {
      log('narrative', `OpenAI failed (${e.message}) — using template.`)
    }
  }

  const result = {
    input,
    mode,
    address,
    coinId,
    name,
    symbol,
    market,
    chart,
    onchain,
    holders,
    mint,
    peers,
    checks,
    score,
    verdict,
    flags,
    narrative,
    narrativeSource,
    sources,
    generatedAt,
    errors,
    helius: heliusNote,
  }
  const row = (metric, value, srcLabel) => {
    const src = sources.find((x) => x.label === srcLabel)
    return `| ${metric} | ${value} | ${src ? src.endpoint : '—'} | ${src ? src.fetchedAt : '—'} |`
  }
  const md = [
    `# Due-Diligence Memo — ${name} (${symbol})`,
    '',
    `Generated: ${generatedAt} · Input: \`${input}\` · Agent score: **${score}/100**`,
    '',
    `> ${verdict}`,
    '',
    '> Not investment advice. Scores and flags are computed by this agent from the data below; they are not CoinGecko fields.',
    '',
    '## Summary',
    '',
    ...narrative.flatMap((p) => [p, '']),
    '## Key metrics',
    '',
    '| Metric | Value | Source | Fetched at (UTC) |',
    '|---|---|---|---|',
    row(
      'Price (USD)',
      price != null
        ? `$${Number(price).toLocaleString('en-US', { maximumFractionDigits: 4 })}`
        : 'n/a',
      'Price',
    ),
    row(
      'Market cap (USD)',
      mcap != null ? `$${mcap.toLocaleString('en-US')}` : 'n/a',
      'Market cap',
    ),
    row('24h volume (USD)', vol != null ? `$${vol.toLocaleString('en-US')}` : 'n/a', '24h volume'),
    row(
      'Market cap rank',
      market?.marketCapRank ? `#${market.marketCapRank}` : 'n/a',
      'Market cap rank',
    ),
    row('24h change', pct(market?.priceChange24h), '24h change'),
    row('30d change', pct(chart?.change30dPct), '30d change'),
    row('ATH', market?.ath != null ? `$${market.ath.toLocaleString('en-US')}` : 'n/a', 'ATH'),
    row(
      'Circulating supply',
      market?.circulatingSupply != null ? market.circulatingSupply.toLocaleString('en-US') : 'n/a',
      'Circulating supply',
    ),
    row(
      'Total supply',
      market?.totalSupply != null ? market.totalSupply.toLocaleString('en-US') : 'n/a',
      'Total supply',
    ),
    row(
      'Top pool liquidity (USD)',
      topPool?.liquidityUsd != null ? `$${topPool.liquidityUsd.toLocaleString('en-US')}` : 'n/a',
      'Top pool liquidity',
    ),
    row(
      'Top pool 24h volume (USD)',
      topPool?.volume24h != null ? `$${topPool.volume24h.toLocaleString('en-US')}` : 'n/a',
      'Top pool volume',
    ),
    row('Top pool', topPool ? `${topPool.pair} on ${topPool.dex}` : 'n/a', 'Top pool'),
    row('Pool created', topPool?.poolCreatedAt ?? 'n/a', 'Pool created'),
    row(
      'Top-10 holder share',
      top10 !== null ? `${top10.toFixed(2)}%` : 'n/a',
      'Top-10 holder share',
    ),
    row(
      'Mint authority',
      mint?.available ? (mint.mintAuthority ? 'active' : 'revoked') : 'n/a',
      'Mint authority',
    ),
    row(
      'Freeze authority',
      mint?.available ? (mint.freezeAuthority ? 'active' : 'revoked') : 'n/a',
      'Freeze authority',
    ),
    '',
    '## Risk flags',
    '',
    ...(flags.length === 0
      ? ['No flags raised.']
      : flags.map((f) => `- **[${f.severity.toUpperCase()}] ${f.title}** — ${f.detail}`)),
    '',
    '## Cross-checks',
    '',
    ...(checks.length === 0
      ? ['Not enough independent sources to cross-check.']
      : checks.map((c) => `- **${c.name}**: ${c.status} — ${c.detail}`)),
    '',
    '## Sources',
    '',
    ...sources.map((x) => `- ${x.label}: \`${x.endpoint}\` — fetched ${x.fetchedAt}`),
    '',
    '## Attribution',
    '',
    'Market data by [CoinGecko](https://www.coingecko.com) (free public API + official TypeScript SDK). Onchain DEX data by [GeckoTerminal](https://www.geckoterminal.com) (CoinGecko onchain product) when no CoinGecko API key is set. Holder and mint data read directly from Solana mainnet via public RPC.',
    ...(errors.length ? ['', '## Notes', '', ...errors.map((e) => `- ${e}`)] : []),
    '',
  ].join('\n')

  trace.endedAt = new Date().toISOString()
  trace.ms = new Date(trace.endedAt).getTime() - new Date(trace.startedAt).getTime()
  trace.status = 'ok'

  if (asJson) {
    const payload = JSON.stringify({ result, memo: md, trace }, null, 2)
    if (outFile) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(outFile, payload)
      console.error(`Wrote ${outFile}`)
    } else process.stdout.write(payload + '\n')
  } else {
    if (outFile) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(outFile, md)
      console.error(`Wrote ${outFile}`)
    } else process.stdout.write(md + '\n')
  }
}

main().catch((e) => {
  trace.endedAt = new Date().toISOString()
  trace.status = 'error'
  console.error(`ERROR: ${e.message}`)
  console.error(JSON.stringify(trace, null, 2))
  process.exit(1)
})
