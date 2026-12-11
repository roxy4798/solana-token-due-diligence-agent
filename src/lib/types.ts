// Shared types for the Token Due-Diligence Agent.
// Every number the agent reports carries a SourceRef: the exact endpoint it
// came from and the time it was fetched. No number is ever invented.

export interface SourceRef {
  label: string
  endpoint: string
  fetchedAt: string // ISO timestamp of the fetch
}

export interface LogEntry {
  id: number
  step: string
  status: 'running' | 'done' | 'failed' | 'skipped'
  detail: string
  endpoint?: string
  fetchedAt?: string
}

export interface TokenMarket {
  coinId: string
  name: string
  symbol: string
  image?: string
  currentPrice: number | null
  marketCap: number | null
  fdv: number | null
  totalVolume: number | null
  priceChange24h: number | null
  marketCapRank: number | null
  circulatingSupply: number | null
  totalSupply: number | null
  ath: number | null
  athChangePct: number | null
  lastUpdated: string | null
}

export interface ChartStats {
  points: { t: number; price: number }[]
  change30dPct: number | null
  volatilityPct: number | null // stdev of daily log returns, annualised-ish (daily %)
  low30d: number | null
  high30d: number | null
}

export interface PoolInfo {
  address: string
  dex: string
  pair: string
  priceUsd: number | null
  liquidityUsd: number | null
  volume24h: number | null
  txns24h: number | null
  poolCreatedAt: string | null
}

export interface OnchainData {
  available: boolean
  source: 'coingecko-onchain' | 'geckoterminal' | 'none'
  reason?: string
  priceUsd: number | null
  fdvUsd: number | null
  marketCapUsd: number | null
  volume24h: number | null
  totalSupply: number | null
  description: string | null
  websites: string[]
  twitter: string | null
  topPools: PoolInfo[]
  fetchedAt: string
}

export interface HolderData {
  available: boolean
  reason?: string
  top10SharePct: number | null
  top10: { address: string; pct: number | null; amount: number | null }[]
  fetchedAt: string
}

export interface MintData {
  available: boolean
  reason?: string
  mintAuthority: string | null // null = revoked (good)
  freezeAuthority: string | null // null = revoked (good)
  supply: number | null
  decimals: number | null
  fetchedAt: string
}

export interface PeerStats {
  categoryName: string
  categoryId: string
  count: number
  medianMarketCap: number | null
  medianVolume24h: number | null
  medianChange24h: number | null
  fetchedAt: string
}

export interface RiskFlag {
  severity: 'high' | 'medium' | 'low' | 'info'
  title: string
  detail: string
  source: SourceRef
}

export interface DueDiligenceResult {
  input: string
  mode: 'address' | 'ticker'
  address: string | null
  coinId: string | null
  name: string
  symbol: string
  image?: string
  market: TokenMarket | null
  chart: ChartStats | null
  onchain: OnchainData | null
  holders: HolderData | null
  mint: MintData | null
  peers: PeerStats | null
  score: number // 0-100, computed by THIS agent (not a CoinGecko field)
  verdict: string
  verdictTone: 'good' | 'mixed' | 'bad'
  flags: RiskFlag[]
  narrative: string[]
  sources: SourceRef[]
  generatedAt: string
  logs: LogEntry[]
}

export interface AgentCallbacks {
  onLog: (entry: LogEntry) => void
}
