// Framework-free pipeline steps — the actual due-diligence logic.
// These functions contain NO agent-framework imports, so they run anywhere:
// the browser (via browserAgent.ts) and Node (via the Mastra workflow in
// agent.ts and the CLI). The Mastra workflow is a thin orchestration layer
// over these exact functions; the browser uses a sequential runner over the
// same functions. One logic, two runtimes — no divergence.

import {
  getCategoryMarkets,
  getCoin,
  getMarketChart,
  getMarkets,
  resolveCategoryId,
  searchCoins,
} from './coingecko'
import { birdeyeCrossCheck, vybeCrossCheck } from './crosscheck'
import { fmtPct } from './format'
import { fetchOnchain } from './onchain'
import { scoreToken } from './scoring'
import { fetchHolders, fetchMintInfo } from './solanaRpc'
import {
  addToolCall,
  endStep,
  newTrace,
  type RunTrace,
  startStep,
  type TraceStep,
  tracedCall,
} from './trace'
import type {
  ChartStats,
  DueDiligenceResult,
  HolderData,
  LogEntry,
  MintData,
  OnchainData,
  PeerStats,
  RiskFlag,
  SourceRef,
  TokenMarket,
} from './types'

export interface PipelineState {
  runId: string
  input: string
  mode?: 'address' | 'ticker'
  address?: string | null
  coinId?: string | null
  name?: string
  symbol?: string
  image?: string
  market?: TokenMarket | null
  chart?: ChartStats | null
  onchain?: OnchainData | null
  onchainExtra?: {
    mintAuthority?: string | null
    freezeAuthority?: string | null
    authorityKnown?: boolean
    top10SharePct?: number | null
    holdersKnown?: boolean
  } | null
  holders?: HolderData | null
  mint?: MintData | null
  peers?: PeerStats | null
  crossChecks?: { provider: string; field: string; value: string; fetchedAt: string }[]
  checks?: { name: string; status: 'ok' | 'warn' | 'info'; detail: string; sources: string[] }[]
  score?: number
  verdict?: string
  verdictTone?: 'good' | 'mixed' | 'bad'
  flags?: RiskFlag[]
  narrative?: string[]
  sources?: SourceRef[]
  generatedAt?: string
  errors?: string[]
}

export interface RunCtx {
  trace: RunTrace
  onLog: (e: LogEntry) => void
  logId: number
}

export function newRunCtx(input: string, onLog: (e: LogEntry) => void): RunCtx {
  return { trace: newTrace(input), onLog, logId: 0 }
}

export function emit(
  ctx: RunCtx,
  step: string,
  status: LogEntry['status'],
  detail: string,
  endpoint?: string,
): void {
  ctx.onLog({
    id: ++ctx.logId,
    step,
    status,
    detail,
    endpoint,
    fetchedAt: new Date().toISOString(),
  })
}

export async function withRetry<T>(fn: () => Promise<T>, tries = 3, baseMs = 1000): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (err) {
      last = err
      if (i < tries - 1) {
        // A 429 will not clear in a second: keyless CoinGecko / GeckoTerminal
        // limits are per-minute and shared by everyone on the same IP (an
        // office NAT, a CI runner), so retrying after 1-2s just spends the
        // remaining tries inside the same limited window. Wait 12s, then 24s,
        // so a later try can land in a fresh window. Other errors keep the
        // short backoff. (The SDK's own retries already ran inside fn().)
        const rateLimited = err instanceof Error && /\b429\b/.test(err.message)
        const delay = (rateLimited ? 12_000 : baseMs) * (i + 1)
        await new Promise((r) => setTimeout(r, delay))
      }
    }
  }
  throw last
}

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

// Well-known Solana tokens, verified against live CoinGecko /search on
// 2026-12-10. Used ONLY to disambiguate an exact ticker match.
const KNOWN: Record<string, { coinId: string; address: string }> = {
  SOL: { coinId: 'solana', address: 'So11111111111111111111111111111111111111112' },
  JUP: {
    coinId: 'jupiter-exchange-solana',
    address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  },
  BONK: { coinId: 'bonk', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
}

function src(label: string, endpoint: string, fetchedAt: string): SourceRef {
  return { label, endpoint, fetchedAt }
}

export async function resolveInput(
  ctx: RunCtx,
  runId: string,
  rawInput: string,
): Promise<PipelineState> {
  const traceStep = startStep(ctx.trace, 'resolve')
  const raw = rawInput.trim()
  try {
    if (ADDRESS_RE.test(raw)) {
      emit(
        ctx,
        'Resolve input',
        'done',
        'Input looks like a Solana mint address.',
        'address format check',
      )
      endStep(traceStep, 'ok')
      return { runId, input: raw, mode: 'address', address: raw, coinId: null, errors: [] }
    }
    const upper = raw.toUpperCase()
    if (KNOWN[upper]) {
      const k = KNOWN[upper]
      emit(
        ctx,
        'Resolve input',
        'done',
        `"${raw}" matched known Solana token ${upper}.`,
        'GET /search (verified 2026-12-10)',
      )
      endStep(traceStep, 'ok')
      return { runId, input: raw, mode: 'ticker', address: k.address, coinId: k.coinId, errors: [] }
    }
    emit(ctx, 'Resolve input', 'running', `Searching CoinGecko for "${raw}"…`, 'GET /search')
    const { data } = await tracedCall(traceStep, 'coingecko.search', '/search', () =>
      withRetry(() => searchCoins(raw)),
    )
    const exact = data.coins.find((c) => c.symbol.toUpperCase() === upper)
    const pick = exact ?? data.coins[0]
    if (!pick)
      throw new Error(
        `CoinGecko /search found nothing for "${raw}". Try a ticker or a Solana mint address.`,
      )
    let address: string | null = null
    try {
      const { data: detail } = await tracedCall(
        traceStep,
        'coingecko.coin',
        `/coins/${pick.id}`,
        () => withRetry(() => getCoin(pick.id)),
      )
      address = detail.platforms?.solana ?? null
      if (!address) {
        emit(
          ctx,
          'Resolve input',
          'done',
          `"${pick.name}" (${pick.symbol}) has no Solana contract on CoinGecko — onchain steps will be skipped.`,
          `/coins/${pick.id}`,
        )
      }
    } catch {
      // Coin detail is best-effort here; market data can still proceed.
    }
    emit(
      ctx,
      'Resolve input',
      'done',
      `Resolved "${raw}" → ${pick.name} (${pick.symbol.toUpperCase()}).`,
      'GET /search',
    )
    endStep(traceStep, 'ok')
    return {
      runId,
      input: raw,
      mode: 'ticker',
      address,
      coinId: pick.id,
      name: pick.name,
      symbol: pick.symbol.toUpperCase(),
      image: pick.large ?? pick.thumb,
      errors: [],
    }
  } catch (err) {
    endStep(traceStep, 'error', err instanceof Error ? err.message : String(err))
    throw err
  }
}

export async function fetchMarketStep(ctx: RunCtx, input: PipelineState): Promise<PipelineState> {
  const traceStep = startStep(ctx.trace, 'fetch-market')
  const state: PipelineState = { ...input, errors: [...(input.errors ?? [])] }
  try {
    if (!state.coinId) {
      emit(ctx, 'Market data', 'skipped', 'No CoinGecko coin id — market data skipped.')
      endStep(traceStep, 'skipped')
      return state
    }
    emit(
      ctx,
      'Market data',
      'running',
      'Fetching price, market cap and volume…',
      'GET /coins/markets',
    )
    const { data: rows, fetchedAt } = await tracedCall(
      traceStep,
      'coingecko.markets',
      '/coins/markets',
      () => withRetry(() => getMarkets([state.coinId!])),
    )
    const row = rows[0]
    if (!row) throw new Error(`CoinGecko has no market data for "${state.coinId}".`)
    const market: TokenMarket = {
      coinId: row.id,
      name: row.name,
      symbol: row.symbol.toUpperCase(),
      image: row.image ?? state.image,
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
    state.market = market
    state.name = market.name
    state.symbol = market.symbol
    state.image = market.image ?? state.image
    emit(
      ctx,
      'Market data',
      'done',
      `${market.name}: $${market.currentPrice ?? 'n/a'} · mcap ${market.marketCap ? '$' + (market.marketCap / 1e9).toFixed(2) + 'B' : 'n/a'} · 24h ${fmtPct(market.priceChange24h)}`,
      '/coins/markets',
    )

    emit(
      ctx,
      'Price history',
      'running',
      'Fetching 30-day price history…',
      'GET /coins/{id}/market_chart',
    )
    try {
      const { data: chart } = await tracedCall(
        traceStep,
        'coingecko.marketChart',
        '/coins/{id}/market_chart',
        () => withRetry(() => getMarketChart(state.coinId!, 30)),
      )
      const prices = chart.prices
      if (prices.length >= 2) {
        const first = prices[0][1]
        const last = prices[prices.length - 1][1]
        const rets: number[] = []
        for (let i = 1; i < prices.length; i++) {
          const prev = prices[i - 1][1]
          const cur = prices[i][1]
          if (prev > 0) rets.push(Math.log(cur / prev))
        }
        const mean = rets.reduce((a, b) => a + b, 0) / Math.max(rets.length, 1)
        const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(rets.length, 1)
        const chartStats: ChartStats = {
          points: prices.map(([t, price]) => ({ t, price })),
          change30dPct: first > 0 ? ((last - first) / first) * 100 : null,
          volatilityPct: Math.sqrt(variance) * 100,
          low30d: Math.min(...prices.map((p) => p[1])),
          high30d: Math.max(...prices.map((p) => p[1])),
        }
        state.chart = chartStats
        emit(
          ctx,
          'Price history',
          'done',
          `30d change ${fmtPct(chartStats.change30dPct)} over ${prices.length} points.`,
          '/coins/{id}/market_chart',
        )
      }
    } catch (err) {
      state.errors!.push(
        `Price history failed: ${err instanceof Error ? err.message : String(err)}`,
      )
      emit(ctx, 'Price history', 'failed', 'Price history unavailable — memo will note it.')
    }

    try {
      const { data: detail } = await tracedCall(
        traceStep,
        'coingecko.coin',
        `/coins/${state.coinId}`,
        () => withRetry(() => getCoin(state.coinId!)),
      )
      const categoryName = detail.categories?.[0] ?? 'Solana Ecosystem'
      const categoryId = (await resolveCategoryId(categoryName)) ?? 'solana-ecosystem'
      if (!state.address && detail.platforms?.solana) state.address = detail.platforms.solana
      emit(
        ctx,
        'Category peers',
        'running',
        `Comparing against the ${categoryId} category…`,
        'GET /coins/markets?category=',
      )
      const { data: peers, fetchedAt: peersAt } = await tracedCall(
        traceStep,
        'coingecko.categoryMarkets',
        '/coins/markets?category=',
        () => withRetry(() => getCategoryMarkets(categoryId, 50)),
      )
      const median = (vals: number[]): number | null => {
        const v = vals.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
        if (v.length === 0) return null
        return v[Math.floor(v.length / 2)]
      }
      const peerStats: PeerStats = {
        categoryName: categoryId.replace(/-/g, ' '),
        categoryId,
        count: peers.length,
        medianMarketCap: median(peers.map((p) => p.market_cap ?? NaN)),
        medianVolume24h: median(peers.map((p) => p.total_volume ?? NaN)),
        medianChange24h: median(peers.map((p) => p.price_change_percentage_24h ?? NaN)),
        fetchedAt: peersAt,
      }
      state.peers = peerStats
      void fetchedAt
      emit(
        ctx,
        'Category peers',
        'done',
        `${peers.length} peers in ${peerStats.categoryName}; median mcap $${peerStats.medianMarketCap ? (peerStats.medianMarketCap / 1e6).toFixed(0) + 'M' : 'n/a'}.`,
        '/coins/markets?category=',
      )
    } catch (err) {
      state.errors!.push(
        `Category comparison failed: ${err instanceof Error ? err.message : String(err)}`,
      )
      emit(ctx, 'Category peers', 'failed', 'Category comparison unavailable.')
    }
    endStep(traceStep, 'ok')
    return state
  } catch (err) {
    endStep(traceStep, 'error', err instanceof Error ? err.message : String(err))
    throw err
  }
}

export async function fetchOnchainStep(ctx: RunCtx, input: PipelineState): Promise<PipelineState> {
  const traceStep: TraceStep = startStep(ctx.trace, 'fetch-onchain')
  const state: PipelineState = { ...input, errors: [...(input.errors ?? [])], crossChecks: [] }
  try {
    if (!state.address) {
      emit(ctx, 'Solana onchain', 'skipped', 'No Solana mint address — onchain steps skipped.')
      endStep(traceStep, 'skipped')
      return state
    }
    emit(
      ctx,
      'Solana onchain',
      'running',
      'Fetching token + top pools from CoinGecko onchain / GeckoTerminal…',
      '/onchain/networks/solana/tokens/{address}',
    )
    const { onchain, extra } = await tracedCall(
      traceStep,
      'onchain.token',
      '/onchain/networks/solana/tokens/{address}',
      () => withRetry(() => fetchOnchain(state.address!)),
    )
    state.onchain = onchain
    state.onchainExtra = extra
    if (!state.name) state.name = 'Unknown token'
    emit(
      ctx,
      'Solana onchain',
      'done',
      onchain.available
        ? `Top pool: ${onchain.topPools[0]?.pair ?? 'none'} on ${onchain.topPools[0]?.dex ?? '—'} · liquidity $${onchain.topPools[0]?.liquidityUsd ? (onchain.topPools[0].liquidityUsd / 1e6).toFixed(2) + 'M' : 'n/a'} (via ${onchain.source}).`
        : 'Onchain data unavailable.',
      onchain.source === 'coingecko-onchain' ? '/onchain (CoinGecko)' : 'api.geckoterminal.com',
    )
    const [bird, vybe] = await Promise.all([
      birdeyeCrossCheck(state.address),
      vybeCrossCheck(state.address),
    ])
    state.crossChecks = [...bird, ...vybe]
    if (bird.length > 0 || vybe.length > 0) {
      emit(
        ctx,
        'Cross-check providers',
        'done',
        `Birdeye/Vybe cross-checks: ${[...bird, ...vybe].length} values.`,
      )
    } else {
      emit(
        ctx,
        'Cross-check providers',
        'skipped',
        'No Birdeye/Vybe keys set — cross-checks skipped (CoinGecko-only path).',
      )
      addToolCall(
        traceStep,
        'crosscheck',
        'birdeye/vybe',
        new Date().toISOString(),
        'skipped',
        'no API keys configured',
      )
    }
    endStep(traceStep, 'ok')
    return state
  } catch (err) {
    state.errors!.push(`Onchain fetch failed: ${err instanceof Error ? err.message : String(err)}`)
    state.onchain = {
      available: false,
      source: 'none',
      reason: err instanceof Error ? err.message : String(err),
      priceUsd: null,
      fdvUsd: null,
      marketCapUsd: null,
      volume24h: null,
      totalSupply: null,
      description: null,
      websites: [],
      twitter: null,
      topPools: [],
      fetchedAt: new Date().toISOString(),
    }
    emit(
      ctx,
      'Solana onchain',
      'failed',
      'Onchain data unavailable — memo will say so instead of guessing.',
    )
    endStep(traceStep, 'error', err instanceof Error ? err.message : String(err))
    return state
  }
}

export async function fetchHoldersStep(ctx: RunCtx, input: PipelineState): Promise<PipelineState> {
  const traceStep = startStep(ctx.trace, 'fetch-holders')
  const state: PipelineState = { ...input, errors: [...(input.errors ?? [])] }
  try {
    if (!state.address) {
      emit(ctx, 'Holders & mint', 'skipped', 'No Solana mint address.')
      endStep(traceStep, 'skipped')
      return state
    }
    emit(
      ctx,
      'Holders & mint',
      'running',
      'Reading mint authority + largest holders from Solana mainnet…',
      'Solana RPC: getAccountInfo / getTokenLargestAccounts',
    )
    const supply = state.onchain?.totalSupply ?? state.market?.totalSupply ?? null
    const [mint, holders] = await Promise.all([
      tracedCall(traceStep, 'solana.getAccountInfo', 'getAccountInfo(mint)', () =>
        fetchMintInfo(state.address!),
      ),
      tracedCall(traceStep, 'solana.getTokenLargestAccounts', 'getTokenLargestAccounts(mint)', () =>
        fetchHolders(state.address!, supply),
      ),
    ])
    state.mint = mint
    state.holders = holders
    emit(
      ctx,
      'Holders & mint',
      'done',
      `Mint authority: ${mint.available ? (mint.mintAuthority ? 'ACTIVE' : 'revoked') : 'unknown'} · freeze: ${mint.available ? (mint.freezeAuthority ? 'ACTIVE' : 'revoked') : 'unknown'} · top-10 share: ${holders.top10SharePct !== null ? holders.top10SharePct.toFixed(1) + '%' : 'unknown'}.`,
      'Solana RPC (public)',
    )
    endStep(traceStep, 'ok')
    return state
  } catch (err) {
    state.errors!.push(
      `Holder/mint fetch failed: ${err instanceof Error ? err.message : String(err)}`,
    )
    emit(ctx, 'Holders & mint', 'failed', 'Holder and mint data unavailable.')
    endStep(traceStep, 'error', err instanceof Error ? err.message : String(err))
    return state
  }
}

export async function verifyStep(ctx: RunCtx, input: PipelineState): Promise<PipelineState> {
  const traceStep = startStep(ctx.trace, 'verify')
  const state: PipelineState = { ...input }
  const checks: NonNullable<PipelineState['checks']> = []
  const relDiff = (a: number, b: number) =>
    Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-12)

  const cgPrice = state.market?.currentPrice ?? null
  const ocPrice = state.onchain?.priceUsd ?? null
  const birdPrice = state.crossChecks?.find((c) => c.field === 'price_usd')
  const prices: { src: string; v: number }[] = []
  if (cgPrice !== null) prices.push({ src: 'CoinGecko /coins/markets', v: cgPrice })
  if (ocPrice !== null) prices.push({ src: 'onchain token data', v: ocPrice })
  if (birdPrice) prices.push({ src: 'Birdeye', v: Number(birdPrice.value) })
  if (prices.length >= 2) {
    const d = relDiff(Math.max(...prices.map((p) => p.v)), Math.min(...prices.map((p) => p.v)))
    checks.push({
      name: 'Price agreement',
      status: d <= 0.05 ? 'ok' : 'warn',
      detail:
        d <= 0.05
          ? `${prices.length} sources agree on price within ${(d * 100).toFixed(1)}%.`
          : `Price differs by ${(d * 100).toFixed(1)}% between sources (${prices.map((p) => `${p.src}: $${p.v}`).join(' vs ')}).`,
      sources: prices.map((p) => p.src),
    })
  } else {
    checks.push({
      name: 'Price agreement',
      status: 'info',
      detail: 'Only one price source available — nothing to cross-check.',
      sources: prices.map((p) => p.src),
    })
  }

  const cgSupply = state.market?.totalSupply ?? null
  const ocSupply = state.onchain?.totalSupply ?? null
  const rpcSupply = state.mint?.supply ?? null
  const supplies: { src: string; v: number }[] = []
  if (cgSupply !== null) supplies.push({ src: 'CoinGecko total_supply', v: cgSupply })
  if (ocSupply !== null) supplies.push({ src: 'onchain total_supply', v: ocSupply })
  if (rpcSupply !== null) supplies.push({ src: 'Solana RPC mint supply', v: rpcSupply })
  if (supplies.length >= 2) {
    const max = Math.max(...supplies.map((p) => p.v))
    const min = Math.min(...supplies.map((p) => p.v))
    const d = relDiff(max, min)
    const cg = supplies.find((p) => p.src.startsWith('CoinGecko'))?.v ?? null
    const oc = supplies.find((p) => p.src.startsWith('onchain'))?.v ?? null
    // Wrapped tokens (e.g. wSOL) report the token-contract supply onchain,
    // while CoinGecko reports the native coin's total supply — different
    // bases, not a disagreement. Only warn on closer-but-off values.
    if (d <= 0.05) {
      checks.push({
        name: 'Supply agreement',
        status: 'ok',
        detail: `${supplies.length} sources agree on total supply within ${(d * 100).toFixed(1)}%.`,
        sources: supplies.map((p) => p.src),
      })
    } else if (cg !== null && oc !== null && oc < cg * 0.5) {
      checks.push({
        name: 'Supply agreement',
        status: 'info',
        detail:
          'Different supply bases, not a disagreement: CoinGecko reports the native coin total supply, while the onchain figure is the wrapped/contract token supply on Solana.',
        sources: supplies.map((p) => p.src),
      })
    } else {
      checks.push({
        name: 'Supply agreement',
        status: 'warn',
        detail:
          'Total supply differs by more than 5% between sources — treat supply-based ratios with care.',
        sources: supplies.map((p) => p.src),
      })
    }
  } else {
    checks.push({
      name: 'Supply agreement',
      status: 'info',
      detail: 'Only one supply source available — nothing to cross-check.',
      sources: supplies.map((p) => p.src),
    })
  }

  const rpcMint = state.mint?.mintAuthority ?? null
  const rpcMintKnown = state.mint?.available ?? false
  const cgMint = state.onchainExtra?.mintAuthority ?? null
  const cgMintKnown = state.onchainExtra?.authorityKnown ?? false
  const birdMint = state.crossChecks?.find((c) => c.field === 'mint_authority')
  const authVotes: string[] = []
  if (rpcMintKnown) authVotes.push(rpcMint ? 'active(RPC)' : 'revoked(RPC)')
  if (cgMintKnown)
    authVotes.push(cgMint ? 'active(CoinGecko onchain)' : 'revoked(CoinGecko onchain)')
  if (birdMint) authVotes.push(`${birdMint.value}(Birdeye)`)
  if (authVotes.length >= 2) {
    const allActive = authVotes.every((v) => v.startsWith('active'))
    const allRevoked = authVotes.every((v) => v.startsWith('revoked'))
    checks.push({
      name: 'Mint authority agreement',
      status: allActive || allRevoked ? 'ok' : 'warn',
      detail:
        allActive || allRevoked
          ? `Sources agree: mint authority is ${allActive ? 'ACTIVE' : 'revoked'} (${authVotes.join(', ')}).`
          : `Sources DISAGREE on mint authority: ${authVotes.join(', ')} — the RPC read is treated as ground truth.`,
      sources: authVotes,
    })
  } else if (authVotes.length === 1) {
    checks.push({
      name: 'Mint authority agreement',
      status: 'info',
      detail: `Only one source reports mint authority: ${authVotes[0]}.`,
      sources: authVotes,
    })
  } else {
    checks.push({
      name: 'Mint authority agreement',
      status: 'info',
      detail: 'No source reported mint authority.',
      sources: [],
    })
  }

  state.checks = checks
  const bad = checks.filter((c) => c.status === 'warn').length
  emit(
    ctx,
    'Verify numbers',
    'done',
    bad === 0
      ? `Cross-checks passed (${checks.length} checks, no disagreements).`
      : `${bad} of ${checks.length} cross-checks disagree — flagged in the memo.`,
    'cross-source verification',
  )
  endStep(traceStep, 'ok')
  return state
}

export async function scoreMemoStep(ctx: RunCtx, input: PipelineState): Promise<PipelineState> {
  const traceStep = startStep(ctx.trace, 'score-memo')
  const state: PipelineState = { ...input }
  try {
    const market = state.market
    const onchain = state.onchain
    const mint = state.mint
    const holders = state.holders
    const extra = state.onchainExtra
    const topPool = onchain?.topPools?.[0]
    const poolAgeDays = topPool?.poolCreatedAt
      ? (Date.now() - new Date(topPool.poolCreatedAt).getTime()) / 86_400_000
      : null
    const mcap = market?.marketCap ?? onchain?.marketCapUsd ?? null
    const vol = market?.totalVolume ?? onchain?.volume24h ?? null
    const fdv = market?.fdv ?? onchain?.fdvUsd ?? null

    const mintKnown = mint?.available ?? false
    const mintAuth = mintKnown
      ? mint!.mintAuthority
      : extra?.authorityKnown
        ? extra.mintAuthority
        : null
    const freezeAuth = mintKnown
      ? mint!.freezeAuthority
      : extra?.authorityKnown
        ? extra.freezeAuthority
        : null
    const authKnown = mintKnown || (extra?.authorityKnown ?? false)
    const top10 = holders?.available
      ? holders.top10SharePct
      : extra?.holdersKnown
        ? (extra.top10SharePct ?? null)
        : null

    const fetchedAt = new Date().toISOString()
    const scored = scoreToken(
      {
        mintAuthority: mintAuth,
        freezeAuthority: freezeAuth,
        mintAuthorityKnown: authKnown,
        freezeAuthorityKnown: authKnown,
        top10SharePct: top10,
        holdersKnown: top10 !== null,
        topPoolLiquidityUsd: topPool?.liquidityUsd ?? null,
        poolAgeDays,
        priceChange24h: market?.priceChange24h ?? null,
        volumeToMcap: mcap && vol ? vol / mcap : null,
        fdvToMcap: mcap && fdv ? fdv / mcap : null,
        change30dPct: state.chart?.change30dPct ?? null,
        athDrawdownPct: market?.athChangePct ?? null,
      },
      (label) =>
        src(
          label,
          label === 'Mint authority' || label === 'Freeze authority'
            ? 'Solana RPC getAccountInfo(mint)'
            : label === 'Holder concentration'
              ? 'Solana RPC getTokenLargestAccounts'
              : label === 'Pool liquidity' || label === 'Pool age'
                ? 'GeckoTerminal / CoinGecko onchain top pools'
                : 'GET /coins/markets',
          fetchedAt,
        ),
    )
    state.score = scored.score
    state.verdict = scored.verdict
    state.verdictTone = scored.verdictTone
    state.flags = scored.flags

    const sources: SourceRef[] = []
    const pushSrc = (label: string, endpoint: string, at: string) =>
      sources.push({ label, endpoint, fetchedAt: at })
    pushSrc('Price', 'GET /coins/markets', fetchedAt)
    pushSrc('Market cap', 'GET /coins/markets', fetchedAt)
    pushSrc('24h volume', 'GET /coins/markets', fetchedAt)
    pushSrc('Market cap rank', 'GET /coins/markets', fetchedAt)
    pushSrc('24h change', 'GET /coins/markets', fetchedAt)
    pushSrc('30d change', 'GET /coins/{id}/market_chart', fetchedAt)
    pushSrc('ATH', 'GET /coins/markets', fetchedAt)
    pushSrc('Circulating supply', 'GET /coins/markets', fetchedAt)
    pushSrc('Total supply', 'GET /coins/markets', fetchedAt)
    pushSrc(
      'Top pool liquidity',
      onchain?.source === 'coingecko-onchain'
        ? 'GET /onchain/networks/solana/tokens/{address}'
        : 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
      onchain?.fetchedAt ?? fetchedAt,
    )
    pushSrc(
      'Top pool volume',
      onchain?.source === 'coingecko-onchain'
        ? 'GET /onchain/networks/solana/tokens/{address}'
        : 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
      onchain?.fetchedAt ?? fetchedAt,
    )
    pushSrc(
      'Top pool',
      onchain?.source === 'coingecko-onchain'
        ? 'GET /onchain/networks/solana/tokens/{address}'
        : 'GET api.geckoterminal.com/networks/solana/tokens/{address}',
      onchain?.fetchedAt ?? fetchedAt,
    )
    pushSrc(
      'Pool created',
      'GET api.geckoterminal.com/networks/solana/pools/{address}',
      onchain?.fetchedAt ?? fetchedAt,
    )
    pushSrc(
      'Top-10 holder share',
      'Solana RPC getTokenLargestAccounts',
      holders?.fetchedAt ?? fetchedAt,
    )
    pushSrc('Mint authority', 'Solana RPC getAccountInfo(mint)', mint?.fetchedAt ?? fetchedAt)
    pushSrc('Freeze authority', 'Solana RPC getAccountInfo(mint)', mint?.fetchedAt ?? fetchedAt)
    state.sources = sources
    state.generatedAt = fetchedAt
    state.narrative = []
    emit(
      ctx,
      'Score & memo',
      'done',
      `Score ${scored.score}/100 — ${scored.verdictTone}. ${scored.flags.length} flags.`,
      'deterministic scoring (agent rules)',
    )
    endStep(traceStep, 'ok')
    return state
  } catch (err) {
    endStep(traceStep, 'error', err instanceof Error ? err.message : String(err))
    throw err
  }
}

export function assembleResult(input: string, s: PipelineState): DueDiligenceResult {
  return {
    input,
    mode: s.mode ?? 'ticker',
    address: s.address ?? null,
    coinId: s.coinId ?? null,
    name: s.name ?? s.market?.name ?? s.input,
    symbol: s.symbol ?? s.market?.symbol ?? '?',
    image: s.image ?? s.market?.image,
    market: s.market ?? null,
    chart: s.chart ?? null,
    onchain: s.onchain ?? null,
    holders: s.holders ?? null,
    mint: s.mint ?? null,
    peers: s.peers ?? null,
    score: s.score ?? 0,
    verdict: s.verdict ?? 'Could not score — not enough data was available.',
    verdictTone: s.verdictTone ?? 'mixed',
    flags: s.flags ?? [],
    narrative: [],
    sources: s.sources ?? [],
    generatedAt: s.generatedAt ?? new Date().toISOString(),
    logs: [],
  }
}
