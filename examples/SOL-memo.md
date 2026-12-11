# Due-Diligence Memo — Solana (SOL)

Generated: 2026-12-10T09:21:32.264Z · Input: `SOL` · Agent score: **85/100**

> Lower risk signals — no major red flags in the data checked.

> Not investment advice. Scores and flags are computed by this agent from the data below; they are not CoinGecko fields.

## Summary

Solana (SOL) is trading at $59.7000 with a market cap of $35.46B and 24h volume of $4.00B. It ranks #7 by market cap on CoinGecko. Over the last 24 hours the price moved -1.2%.

Over the last 30 days the price changed -30.2% (30-day range $53.9469 – $85.5123). Typical daily moves are around 1.0%.

On Solana, the largest pool is MONERO / SOL on raydium-clmm, holding $1.90B in liquidity with $3.62M traded in the last 24 hours. That pool was created on 2026-12-05.

Security checks on the mint: the mint authority is revoked (no new tokens can be created) and the freeze authority is revoked.

Compared with 50 tokens in the smart contract platform category, this token's market cap of $35.46B sits against a category median of $934.09M, and its 24h volume of $4.00B against a median of $62.00M.

Verdict (score 85/100): Lower risk signals — no major red flags in the data checked. This is a data summary, not investment advice — every number above links to the live source it came from, so you can check it yourself.

## Key metrics

| Metric | Value | Source | Fetched at (UTC) |
|---|---|---|---|
| Price (USD) | $59.7 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| Market cap (USD) | $35,464,678,253 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| 24h volume (USD) | $4,002,021,747 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| Market cap rank | #7 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| 24h change | -1.2% | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| 30d change | -30.2% | GET /coins/{id}/market_chart | 2026-12-10T09:21:32.264Z |
| ATH | $293.31 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| Circulating supply | 593,920,882.696 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| Total supply | 639,013,097.229 | GET /coins/markets | 2026-12-10T09:21:32.264Z |
| Top pool liquidity (USD) | $1,898,777,679.931 | GET api.geckoterminal.com/networks/solana/tokens/{address} | 2026-12-10T09:21:32.264Z |
| Top pool 24h volume (USD) | $3,623,681.542 | GET api.geckoterminal.com/networks/solana/tokens/{address} | 2026-12-10T09:21:32.264Z |
| Top pool | MONERO / SOL on raydium-clmm | GET api.geckoterminal.com/networks/solana/tokens/{address} | 2026-12-10T09:21:32.264Z |
| Pool created | 2026-12-05T21:51:01Z | GET api.geckoterminal.com/networks/solana/pools/{address} | 2026-12-10T09:21:32.264Z |
| Top-10 holder share | n/a | Solana RPC getTokenLargestAccounts | 2026-12-10T09:21:32.264Z |
| Mint authority | revoked | Solana RPC getAccountInfo(mint) | 2026-12-10T09:21:32.264Z |
| Freeze authority | revoked | Solana RPC getAccountInfo(mint) | 2026-12-10T09:21:32.264Z |

## Risk flags

- **[LOW] Mint authority revoked** — No one can mint new tokens of this mint.
- **[LOW] Freeze authority revoked** — No one can freeze holder accounts.
- **[INFO] Holder concentration unknown** — No holder distribution was available from any source.
- **[HIGH] Top pool is only 4 days old** — Very new pools have no track record.

## Cross-checks

- **Price agreement**: ok — 2 sources agree within 0.4%.
- **Supply agreement**: info — Different supply bases, not a disagreement: CoinGecko reports the native coin total supply, while the onchain figure is the wrapped/contract token supply on Solana.

## Sources

- Price: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- Market cap: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- 24h volume: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- Market cap rank: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- 24h change: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- 30d change: `GET /coins/{id}/market_chart` — fetched 2026-12-10T09:21:32.264Z
- ATH: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- Circulating supply: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- Total supply: `GET /coins/markets` — fetched 2026-12-10T09:21:32.264Z
- Top pool liquidity: `GET api.geckoterminal.com/networks/solana/tokens/{address}` — fetched 2026-12-10T09:21:32.264Z
- Top pool volume: `GET api.geckoterminal.com/networks/solana/tokens/{address}` — fetched 2026-12-10T09:21:32.264Z
- Top pool: `GET api.geckoterminal.com/networks/solana/tokens/{address}` — fetched 2026-12-10T09:21:32.264Z
- Pool created: `GET api.geckoterminal.com/networks/solana/pools/{address}` — fetched 2026-12-10T09:21:32.264Z
- Top-10 holder share: `Solana RPC getTokenLargestAccounts` — fetched 2026-12-10T09:21:32.264Z
- Mint authority: `Solana RPC getAccountInfo(mint)` — fetched 2026-12-10T09:21:32.264Z
- Freeze authority: `Solana RPC getAccountInfo(mint)` — fetched 2026-12-10T09:21:32.264Z

## Attribution

Market data by [CoinGecko](https://www.coingecko.com) (free public API + official TypeScript SDK). Onchain DEX data by [GeckoTerminal](https://www.geckoterminal.com) (CoinGecko onchain product) when no CoinGecko API key is set. Holder and mint data read directly from Solana mainnet via public RPC.
