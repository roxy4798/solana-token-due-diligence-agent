// CoinGecko access via the OFFICIAL TypeScript SDK
// (@coingecko/coingecko-typescript v9.1.0) — the primary client, as required.
// Method names verified against the installed SDK's type definitions and the
// Docs MCP (search_coingecko_api): client.search.get, client.coins.markets.get,
// client.coins.marketChart.get, client.coins.getID, client.coins.categories.get,
// client.onchain.networks.tokens.info.get / .getAddress.
// Client: new Coingecko({ demoAPIKey?, environment: 'demo' }).
// Keyless (no demoAPIKey) works for market endpoints; /onchain/* returns 401
// without a key (verified live 2026-12-10) — see onchain.ts for the fallback.
//
// Around the SDK sits our own layer, required by the hackathon brief:
//  - in-memory cache (TTL 120s) + serialised queue with a minimum 900ms gap,
//    so the free tier is never hammered;
//  - Zod runtime validation of every response before it is used;
//  - typed SDK errors mapped to honest, human-readable messages.

import Coingecko from '@coingecko/coingecko-typescript'
import {
  categoriesResponseSchema,
  coinDetailSchema,
  marketChartSchema,
  marketsResponseSchema,
  searchResponseSchema,
} from './validate'

const CACHE_TTL_MS = 120_000
const MIN_GAP_MS = 900

const cache = new Map<string, { at: number; data: unknown }>()

let queue: Promise<unknown> = Promise.resolve()
let lastCallAt = 0

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export function coingeckoApiKeyConfigured(): boolean {
  const k = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_COINGECKO_API_KEY
  return Boolean(k && k.trim())
}

let client: Coingecko | null = null
export function getClient(): Coingecko {
  if (!client) {
    const key = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_COINGECKO_API_KEY
    client = new Coingecko({
      demoAPIKey: key && key.trim() ? key.trim() : undefined,
      environment: 'demo',
      maxRetries: 2,
      // SDK default is 60s per attempt; with its 2 retries inside our own
      // 3-try pipeline retry, one hung endpoint could eat ~9 minutes.
      // 20s matches the raw-fetch calls and still retries on top.
      timeout: 20_000,
    })
  }
  return client
}

// The SDK refuses keyless use unless the auth header is EXPLICITLY omitted
// on the request (verified in the SDK source: its validateHeaders accepts a
// null header as "omitted"). Without this, every keyless call throws
// "Could not resolve authentication method". With a key set, no override.
function keylessOpts(): { headers: { 'x-cg-demo-api-key': null } } | undefined {
  return coingeckoApiKeyConfigured() ? undefined : { headers: { 'x-cg-demo-api-key': null } }
}

/** Run a task through the rate-limit queue and cache. */
async function queued<T>(
  cacheKey: string,
  task: () => Promise<T>,
): Promise<{ data: T; fetchedAt: string }> {
  const cached = cache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { data: cached.data as T, fetchedAt: new Date(cached.at).toISOString() }
  }
  const run = queue.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCallAt)
    if (wait > 0) await sleep(wait)
    lastCallAt = Date.now()
    const data = await task()
    const fetchedAt = new Date().toISOString()
    cache.set(cacheKey, { at: Date.now(), data })
    return { data, fetchedAt }
  })
  queue = run.catch(() => undefined)
  return run
}

function describeError(err: unknown, where: string): Error {
  if (err instanceof Coingecko.RateLimitError) {
    return new Error(
      `CoinGecko rate limit (429) during ${where}. Free tier is limited — wait a minute and retry.`,
    )
  }
  if (err instanceof Coingecko.NotFoundError) {
    return new Error(`CoinGecko: not found during ${where} (invalid id or endpoint).`)
  }
  if (err instanceof Coingecko.APIError) {
    return new Error(`CoinGecko API error during ${where}: HTTP ${err.status}.`)
  }
  if (err instanceof Error) return new Error(`CoinGecko ${where} failed: ${err.message}`)
  return new Error(`CoinGecko ${where} failed with an unknown error.`)
}

export async function searchCoins(query: string) {
  return queued(`search:${query}`, async () => {
    try {
      const res = await getClient().search.get({ query }, keylessOpts())
      return searchResponseSchema.parse(res)
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('CoinGecko')) throw err
      // ZodError or SDK error
      if (err && typeof err === 'object' && 'issues' in err) {
        throw new Error(`CoinGecko /search returned an unexpected shape for "${query}".`)
      }
      throw describeError(err, '/search')
    }
  })
}

export async function getMarkets(ids: string[]) {
  return queued(`markets:${ids.join(',')}`, async () => {
    try {
      const res = await getClient().coins.markets.get(
        {
          vs_currency: 'usd',
          ids: ids.join(','),
          per_page: Math.max(ids.length, 1),
          page: 1,
          sparkline: false,
          price_change_percentage: '24h',
        },
        keylessOpts(),
      )
      return marketsResponseSchema.parse(res)
    } catch (err) {
      if (err && typeof err === 'object' && 'issues' in err) {
        throw new Error('CoinGecko /coins/markets returned an unexpected shape.')
      }
      throw describeError(err, '/coins/markets')
    }
  })
}

export async function getCategoryMarkets(categoryId: string, perPage = 50) {
  return queued(`catmarkets:${categoryId}`, async () => {
    try {
      const res = await getClient().coins.markets.get(
        {
          vs_currency: 'usd',
          category: categoryId,
          order: 'market_cap_desc',
          per_page: perPage,
          page: 1,
          sparkline: false,
          price_change_percentage: '24h',
        },
        keylessOpts(),
      )
      return marketsResponseSchema.parse(res)
    } catch (err) {
      if (err && typeof err === 'object' && 'issues' in err) {
        throw new Error('CoinGecko category markets returned an unexpected shape.')
      }
      throw describeError(err, '/coins/markets (category)')
    }
  })
}

// NOTE (browser compat, verified 2026-12-10): the SDK's coins.getID does
// NOT strip the null 'x-cg-demo-api-key' header the way its other methods
// do. In Node the header is dropped and the call works; in a browser the
// header is sent literally as "null", CoinGecko answers 401 ("API Key
// Missing"), and the 401 response carries no Access-Control-Allow-Origin
// header, so Chromium reports a CORS block and the whole investigation
// stalls. Plain fetch with NO auth header is a simple CORS request and
// returns 200 in both runtimes (verified live), so getCoin uses raw fetch
// while search/markets/marketChart/categories stay on the official SDK.
export async function getCoin(id: string) {
  return queued(`coin:${id}`, async () => {
    try {
      const url =
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}` +
        `?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`
      // Bounded like every other call here (the SDK paths get a 20s client
      // timeout): a hung socket must fail the step, not the whole memo.
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
      if (!res.ok) throw new Error(`CoinGecko /coins/${id} returned HTTP ${res.status}.`)
      return coinDetailSchema.parse(await res.json())
    } catch (err) {
      if (err && typeof err === 'object' && 'issues' in err) {
        throw new Error(`CoinGecko /coins/${id} returned an unexpected shape.`)
      }
      throw describeError(err, `/coins/${id}`)
    }
  })
}

export async function getMarketChart(id: string, days = 30) {
  return queued(`chart:${id}:${days}`, async () => {
    try {
      const res = await getClient().coins.marketChart.get(
        id,
        {
          vs_currency: 'usd',
          days: String(days),
        },
        keylessOpts(),
      )
      return marketChartSchema.parse(res)
    } catch (err) {
      if (err && typeof err === 'object' && 'issues' in err) {
        throw new Error(`CoinGecko /coins/${id}/market_chart returned an unexpected shape.`)
      }
      throw describeError(err, `/coins/${id}/market_chart`)
    }
  })
}

export async function getCategories() {
  return queued('categories', async () => {
    try {
      const res = await getClient().coins.categories.get(undefined, keylessOpts())
      return categoriesResponseSchema.parse(res)
    } catch (err) {
      if (err && typeof err === 'object' && 'issues' in err) {
        throw new Error('CoinGecko /coins/categories returned an unexpected shape.')
      }
      throw describeError(err, '/coins/categories')
    }
  })
}

/**
 * /coins/{id} returns category NAMES (e.g. "Layer 1 (L1)"), but
 * /coins/markets?category= needs the category ID (e.g. "layer-1").
 * Passing a name returns 404 — resolve it through the categories list.
 */
export async function resolveCategoryId(nameOrId: string): Promise<string | null> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const want = norm(nameOrId)
  try {
    const { data } = await getCategories()
    const hit = data.find((c) => norm(c.id) === want || norm(c.name) === want)
    return hit ? hit.id : null
  } catch {
    return null
  }
}

export const COINGECKO_ATTRIBUTION_URL = 'https://www.coingecko.com'
