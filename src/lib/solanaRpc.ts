// Direct Solana onchain reads with @solana/web3.js — the same primitive
// that sendaifun/solana-agent-kit is built on. This agent is READ-ONLY:
// it never signs, never sends a transaction, and never asks for a wallet.
// Two reads:
//  - getTokenLargestAccounts → top-10 share of total supply (concentration)
//  - getAccountInfo(mint) → SPL Token mint layout → mint/freeze authority
// Public RPC endpoints, no key. If both fail, the fields are reported as
// unavailable — never guessed.

import { Connection, PublicKey } from '@solana/web3.js'
import type { HolderData, MintData } from './types'

const RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
  'https://rpc.ankr.com/solana',
  'https://solana.api.onfinality.io/public',
]

// web3.js sets no fetch timeout of its own, so one hung public RPC could
// stall an investigation forever instead of falling through to the next
// endpoint. Bound every request; the endpoint walk below is the retry.
const RPC_TIMEOUT_MS = 10_000

async function withRpc<T>(fn: (conn: Connection) => Promise<T>): Promise<T> {
  let lastErr: unknown
  for (const url of RPCS) {
    // One retry after a short backoff: public RPCs often 429 briefly.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const conn = new Connection(url, {
          commitment: 'confirmed',
          // We already retry across endpoints; web3.js's built-in 429 loop
          // (5 tries on the same endpoint) would only multiply the wait.
          disableRetryOnRateLimit: true,
          fetchMiddleware: (info, init, fetch) =>
            fetch(info, { ...init, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) }),
        })
        return await fn(conn)
      } catch (err) {
        lastErr = err
        if (attempt === 0) await new Promise((r) => setTimeout(r, 2000))
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Solana RPC failed')
}

/** SPL Token mint layout (82 bytes): option u32, authority 32B, supply u64,
 *  decimals u8, isInitialized u8, freeze option u32, freeze authority 32B. */
function parseMint(data: Buffer): {
  mintAuthority: string | null
  freezeAuthority: string | null
  supply: number
  decimals: number
} {
  const mintOpt = data.readUInt32LE(0)
  const mintAuthority = mintOpt === 1 ? new PublicKey(data.subarray(4, 36)).toBase58() : null
  const supply = Number(data.readBigUInt64LE(36))
  const decimals = data[44]
  const freezeOpt = data.readUInt32LE(46)
  const freezeAuthority = freezeOpt === 1 ? new PublicKey(data.subarray(50, 82)).toBase58() : null
  return { mintAuthority, freezeAuthority, supply, decimals }
}

export async function fetchMintInfo(address: string): Promise<MintData> {
  const fetchedAt = new Date().toISOString()
  try {
    const mint = new PublicKey(address)
    const parsed = await withRpc(async (conn) => {
      const info = await conn.getAccountInfo(mint)
      if (!info) throw new Error('Mint account not found on Solana mainnet')
      return parseMint(Buffer.from(info.data))
    })
    return {
      available: true,
      mintAuthority: parsed.mintAuthority,
      freezeAuthority: parsed.freezeAuthority,
      supply: parsed.supply,
      decimals: parsed.decimals,
      fetchedAt,
    }
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Solana RPC failed',
      mintAuthority: null,
      freezeAuthority: null,
      supply: null,
      decimals: null,
      fetchedAt,
    }
  }
}

export async function fetchHolders(
  address: string,
  totalSupply: number | null,
): Promise<HolderData> {
  const fetchedAt = new Date().toISOString()
  try {
    const mint = new PublicKey(address)
    const accounts = await withRpc((conn) => conn.getTokenLargestAccounts(mint))
    const top = accounts.value.slice(0, 10)
    const supply = totalSupply ?? null
    const top10Sum = top.reduce((s, a) => s + (a.uiAmount ?? 0), 0)
    const top10SharePct = supply && supply > 0 ? (top10Sum / supply) * 100 : null
    return {
      available: top10SharePct !== null,
      reason:
        top10SharePct === null ? 'Total supply unknown, cannot compute top-10 share.' : undefined,
      top10SharePct,
      top10: top.map((a) => ({
        address: a.address.toBase58(),
        amount: a.uiAmount ?? null,
        pct: supply && supply > 0 ? ((a.uiAmount ?? 0) / supply) * 100 : null,
      })),
      fetchedAt,
    }
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Solana RPC failed',
      top10SharePct: null,
      top10: [],
      fetchedAt,
    }
  }
}
