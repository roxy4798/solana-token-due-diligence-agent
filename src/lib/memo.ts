// Deterministic memo narrative + Markdown export.
// The narrative is a TEMPLATE filled with fetched numbers — no LLM needed.
// When OPENAI_API_KEY is set, the CLI may replace the narrative paragraphs
// with an LLM draft built from the same numbers (scripts/due-diligence.mjs);
// the web app always uses this template. Every number in the memo is
// followed by its source (endpoint + fetch time) in the Sources section,
// and the Markdown export carries the same citations.

import { fmtDate, fmtNum, fmtPct, fmtUsd, fmtUsdFull } from './format'
import type { DueDiligenceResult } from './types'

export function buildNarrative(r: DueDiligenceResult): string[] {
  const p: string[] = []
  const price = r.market?.currentPrice ?? r.onchain?.priceUsd
  const mcap = r.market?.marketCap ?? r.onchain?.marketCapUsd
  const vol = r.market?.totalVolume ?? r.onchain?.volume24h

  p.push(
    `${r.name} (${r.symbol}) is trading at ${price !== null && price !== undefined ? fmtUsd(price, price < 1 ? 4 : 2) : 'an unknown price'} with a market cap of ${fmtUsd(mcap)} and 24h volume of ${fmtUsd(vol)}. ` +
      (r.market?.marketCapRank
        ? `It ranks #${r.market.marketCapRank} by market cap on CoinGecko. `
        : '') +
      (r.market?.priceChange24h !== null && r.market?.priceChange24h !== undefined
        ? `Over the last 24 hours the price moved ${fmtPct(r.market.priceChange24h)}.`
        : ''),
  )

  if (r.chart?.change30dPct !== null && r.chart?.change30dPct !== undefined) {
    p.push(
      `Over the last 30 days the price changed ${fmtPct(r.chart.change30dPct)} (30-day range ${fmtUsd(r.chart.low30d)} – ${fmtUsd(r.chart.high30d)}). ` +
        (r.chart.volatilityPct !== null && r.chart.volatilityPct !== undefined
          ? `Typical daily moves are around ${r.chart.volatilityPct.toFixed(1)}%, so short-term swings of that size are normal for this token.`
          : ''),
    )
  }

  const topPool = r.onchain?.topPools?.[0]
  if (topPool) {
    p.push(
      `On Solana, the largest pool is ${topPool.pair} on ${topPool.dex}, holding ${fmtUsd(topPool.liquidityUsd)} in liquidity with ${fmtUsd(topPool.volume24h)} traded in the last 24 hours. ` +
        (topPool.poolCreatedAt
          ? `That pool was created on ${fmtDate(topPool.poolCreatedAt).slice(0, 10)}.`
          : ''),
    )
  } else if (r.onchain && !r.onchain.available) {
    p.push(
      'No Solana onchain pool data could be fetched for this token, so liquidity could not be checked.',
    )
  }

  if (r.mint?.available) {
    p.push(
      `Security checks on the mint: the mint authority is ${r.mint.mintAuthority ? 'STILL ACTIVE (new tokens can be created)' : 'revoked (no new tokens can be created)'} and the freeze authority is ${r.mint.freezeAuthority ? 'STILL ACTIVE (accounts can be frozen)' : 'revoked'}.`,
    )
  } else if (r.onchain?.source === 'coingecko-onchain') {
    p.push('Mint and freeze authority were read from CoinGecko onchain token info (see flags).')
  }

  if (r.holders?.available && r.holders.top10SharePct !== null) {
    p.push(
      `The top 10 holders own ${r.holders.top10SharePct.toFixed(1)}% of the total supply. ` +
        (r.holders.top10SharePct > 50
          ? 'That is a high concentration: a few wallets selling could move the price sharply.'
          : r.holders.top10SharePct > 30
            ? 'That is a moderate concentration.'
            : 'Ownership is relatively spread out.'),
    )
  }

  if (r.peers) {
    p.push(
      `Compared with ${r.peers.count} tokens in the ${r.peers.categoryName} category, this token's market cap of ${fmtUsd(mcap)} sits against a category median of ${fmtUsd(r.peers.medianMarketCap)}, and its 24h volume of ${fmtUsd(vol)} against a median of ${fmtUsd(r.peers.medianVolume24h)}.`,
    )
  }

  p.push(
    `Verdict (score ${r.score}/100): ${r.verdict} This is a data summary, not investment advice — every number above links to the live source it came from, so you can check it yourself.`,
  )
  return p
}

export function buildMemoMarkdown(r: DueDiligenceResult): string {
  const lines: string[] = []
  const price = r.market?.currentPrice ?? r.onchain?.priceUsd
  const mcap = r.market?.marketCap ?? r.onchain?.marketCapUsd
  const vol = r.market?.totalVolume ?? r.onchain?.volume24h
  const topPool = r.onchain?.topPools?.[0]

  lines.push(`# Due-Diligence Memo — ${r.name} (${r.symbol})`)
  lines.push('')
  lines.push(
    `Generated: ${fmtDate(r.generatedAt)} · Input: \`${r.input}\` · Agent score: **${r.score}/100**`,
  )
  lines.push('')
  lines.push(`> ${r.verdict}`)
  lines.push('')
  lines.push(
    '> Not investment advice. Scores and flags are computed by this agent from the data below; they are not CoinGecko fields.',
  )
  lines.push('')
  lines.push('## Summary')
  lines.push('')
  for (const para of r.narrative) lines.push(para, '')
  lines.push('## Key metrics')
  lines.push('')
  lines.push('| Metric | Value | Source | Fetched at (UTC) |')
  lines.push('|---|---|---|---|')
  const row = (metric: string, value: string, srcLabel: string) => {
    const s = r.sources.find((x) => x.label === srcLabel)
    lines.push(
      `| ${metric} | ${value} | ${s ? s.endpoint : '—'} | ${s ? fmtDate(s.fetchedAt) : '—'} |`,
    )
  }
  row('Price (USD)', price != null ? fmtUsdFull(price) : 'n/a', 'Price')
  row('Market cap (USD)', mcap != null ? fmtUsdFull(mcap) : 'n/a', 'Market cap')
  row('24h volume (USD)', vol != null ? fmtUsdFull(vol) : 'n/a', '24h volume')
  row(
    'Market cap rank',
    r.market?.marketCapRank ? `#${r.market.marketCapRank}` : 'n/a',
    'Market cap rank',
  )
  row('24h change', fmtPct(r.market?.priceChange24h), '24h change')
  row('30d change', fmtPct(r.chart?.change30dPct), '30d change')
  row('ATH', r.market?.ath != null ? fmtUsdFull(r.market.ath) : 'n/a', 'ATH')
  row(
    'Circulating supply',
    r.market?.circulatingSupply != null ? fmtNum(r.market.circulatingSupply) : 'n/a',
    'Circulating supply',
  )
  row(
    'Total supply',
    r.market?.totalSupply != null ? fmtNum(r.market.totalSupply) : 'n/a',
    'Total supply',
  )
  row(
    'Top pool liquidity (USD)',
    topPool?.liquidityUsd != null ? fmtUsdFull(topPool.liquidityUsd) : 'n/a',
    'Top pool liquidity',
  )
  row(
    'Top pool 24h volume (USD)',
    topPool?.volume24h != null ? fmtUsdFull(topPool.volume24h) : 'n/a',
    'Top pool volume',
  )
  row('Top pool', topPool ? `${topPool.pair} on ${topPool.dex}` : 'n/a', 'Top pool')
  row(
    'Pool created',
    topPool?.poolCreatedAt ? fmtDate(topPool.poolCreatedAt) : 'n/a',
    'Pool created',
  )
  row(
    'Top-10 holder share',
    r.holders?.top10SharePct != null ? `${r.holders.top10SharePct.toFixed(2)}%` : 'n/a',
    'Top-10 holder share',
  )
  row(
    'Mint authority',
    r.mint?.available ? (r.mint.mintAuthority ? 'active' : 'revoked') : 'n/a',
    'Mint authority',
  )
  row(
    'Freeze authority',
    r.mint?.available ? (r.mint.freezeAuthority ? 'active' : 'revoked') : 'n/a',
    'Freeze authority',
  )
  lines.push('')
  lines.push('## Risk flags')
  lines.push('')
  if (r.flags.length === 0) lines.push('No flags raised.')
  for (const f of r.flags) {
    lines.push(
      `- **[${f.severity.toUpperCase()}] ${f.title}** — ${f.detail} _(source: ${f.source.endpoint}, ${fmtDate(f.source.fetchedAt)})_`,
    )
  }
  lines.push('')
  lines.push('## Sources')
  lines.push('')
  for (const s of r.sources) {
    lines.push(`- ${s.label}: \`${s.endpoint}\` — fetched ${fmtDate(s.fetchedAt)}`)
  }
  lines.push('')
  lines.push('## Attribution')
  lines.push('')
  lines.push(
    'Market data by [CoinGecko](https://www.coingecko.com) (free public API + official TypeScript SDK). Onchain DEX data by [GeckoTerminal](https://www.geckoterminal.com) (CoinGecko onchain product) when no CoinGecko API key is set. Holder and mint data read directly from Solana mainnet via public RPC.',
  )
  return lines.join('\n')
}
