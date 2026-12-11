// Live smoke test — hits every data source the agent depends on and prints
// a one-line verdict per endpoint. No keys needed.
const cases = [
  ['CoinGecko /search', 'https://api.coingecko.com/api/v3/search?query=solana'],
  [
    'CoinGecko /coins/markets',
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=solana&per_page=1',
  ],
  [
    'CoinGecko /coins/{id}/market_chart',
    'https://api.coingecko.com/api/v3/coins/solana/market_chart?vs_currency=usd&days=7',
  ],
  [
    'CoinGecko /coins/categories',
    'https://api.coingecko.com/api/v3/coins/categories?order=market_cap_desc&per_page=3',
  ],
  [
    'CoinGecko /onchain (expect 401 keyless)',
    'https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/So11111111111111111111111111111111111111112/info',
  ],
  [
    'GeckoTerminal token (Solana)',
    'https://api.geckoterminal.com/api/v2/networks/solana/tokens/So11111111111111111111111111111111111111112',
  ],
  [
    'GeckoTerminal token info (BONK)',
    'https://api.geckoterminal.com/api/v2/networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/info',
  ],
]
let failed = 0
for (const [name, url] of cases) {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } })
    const body = await res.text()
    const note = name.includes('401')
      ? res.status === 401
        ? 'OK (401 as documented — needs a key)'
        : `UNEXPECTED ${res.status}`
      : res.ok
        ? `OK (${body.length} bytes)`
        : `FAIL ${res.status}`
    console.log(
      `${res.ok || name.includes('401') ? 'PASS' : 'FAIL'}  ${name}: HTTP ${res.status} — ${note}`,
    )
    if (!res.ok && !name.includes('401')) failed++
    if (name.includes('401') && res.status !== 401) failed++
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
  await new Promise((r) => setTimeout(r, 800))
}
// Solana RPC
try {
  const res = await fetch('https://api.mainnet-beta.solana.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getTokenLargestAccounts',
      params: ['So11111111111111111111111111111111111111112', { commitment: 'confirmed' }],
    }),
  })
  const j = await res.json()
  const ok = Array.isArray(j.result?.value) && j.result.value.length > 0
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  Solana RPC getTokenLargestAccounts: ${ok ? `${j.result.value.length} accounts` : JSON.stringify(j).slice(0, 200)}`,
  )
  if (!ok) failed++
} catch (e) {
  failed++
  console.log(`FAIL  Solana RPC: ${e.message}`)
}
console.log(failed === 0 ? 'SMOKE: all sources reachable.' : `SMOKE: ${failed} failure(s).`)
process.exit(failed === 0 ? 0 : 1)
