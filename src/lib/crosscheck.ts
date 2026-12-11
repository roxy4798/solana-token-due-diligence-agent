// OPTIONAL cross-check providers (round 3). Every one needs its own API key,
// so every one is env-gated with graceful degradation: without a key the
// step is SKIPPED with a log line, and the CoinGecko-only path still runs
// fully. No key is ever read from anywhere except runtime env vars.
//
//  - Birdeye (https://public-api.birdeye.so): token price + token security
//    (mint/freeze authority, holder concentration) as a cross-check.
//  - Vybe (https://api.vybenetwork.xyz): top token holders.
//  - Dune: not implemented — CoinGecko + GeckoTerminal + Solana RPC already
//    cover the memo's numbers; adding Dune would need a key and a query ID
//    for no new memo field. Noted here so the omission is deliberate.
//  - Helius DAS: CLI-only enrichment (scripts/due-diligence.mjs), because a
//    Helius key must never ship in a browser bundle.

export interface CrossCheck {
  provider: string
  field: string
  value: string
  fetchedAt: string
}

function env(key: string): string | null {
  const v = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[key]
  return v && v.trim() ? v.trim() : null
}

export function crossCheckProvidersAvailable(): string[] {
  const out: string[] = []
  if (env('VITE_BIRDEYE_API_KEY')) out.push('Birdeye')
  if (env('VITE_VYBE_API_KEY')) out.push('Vybe')
  return out
}

/** Birdeye price + security cross-check. Returns [] when no key / on error. */
export async function birdeyeCrossCheck(address: string): Promise<CrossCheck[]> {
  const key = env('VITE_BIRDEYE_API_KEY')
  if (!key) return []
  const out: CrossCheck[] = []
  try {
    const priceRes = await fetch(`https://public-api.birdeye.so/defi/price?address=${address}`, {
      headers: { 'X-API-KEY': key, accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
    if (priceRes.ok) {
      const j = (await priceRes.json()) as { data?: { value?: number } }
      if (typeof j.data?.value === 'number') {
        out.push({
          provider: 'Birdeye',
          field: 'price_usd',
          value: String(j.data.value),
          fetchedAt: new Date().toISOString(),
        })
      }
    }
    const secRes = await fetch(
      `https://public-api.birdeye.so/defi/token_security?address=${address}`,
      {
        headers: { 'X-API-KEY': key, accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      },
    )
    if (secRes.ok) {
      const j = (await secRes.json()) as {
        data?: { mintAuthority?: string | null; freezeAuthority?: string | null }
      }
      if (j.data) {
        out.push({
          provider: 'Birdeye',
          field: 'mint_authority',
          value: j.data.mintAuthority ? 'active' : 'revoked',
          fetchedAt: new Date().toISOString(),
        })
        out.push({
          provider: 'Birdeye',
          field: 'freeze_authority',
          value: j.data.freezeAuthority ? 'active' : 'revoked',
          fetchedAt: new Date().toISOString(),
        })
      }
    }
  } catch {
    // Cross-checks must never break the main path.
  }
  return out
}

/** Vybe top-holders cross-check. Returns [] when no key / on error. */
export async function vybeCrossCheck(address: string): Promise<CrossCheck[]> {
  const key = env('VITE_VYBE_API_KEY')
  if (!key) return []
  try {
    const res = await fetch(`https://api.vybenetwork.xyz/token/${address}/top-holders?limit=10`, {
      headers: { 'X-API-KEY': key, accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) return []
    const j = (await res.json()) as { data?: { holders?: { percentageOfSupplyHeld?: number }[] } }
    const holders = j.data?.holders ?? []
    if (holders.length === 0) return []
    const top10 = holders.slice(0, 10).reduce((s, h) => s + (h.percentageOfSupplyHeld ?? 0), 0)
    return [
      {
        provider: 'Vybe',
        field: 'top10_share_pct',
        value: top10.toFixed(2),
        fetchedAt: new Date().toISOString(),
      },
    ]
  } catch {
    return []
  }
}
