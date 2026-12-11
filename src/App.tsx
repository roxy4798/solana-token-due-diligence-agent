import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Loader2,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PriceChart from './components/PriceChart'
import { Button } from './components/ui/button'
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from './components/ui/card'
import { type RunOutcome, runDueDiligenceBrowser } from './lib/browserAgent'
import { fmtDate, fmtPct, fmtUsd, fmtUsdFull, timeAgo } from './lib/format'
import { buildMemoMarkdown } from './lib/memo'
import type { RunTrace } from './lib/trace'
import type { DueDiligenceResult, LogEntry } from './lib/types'

const EXAMPLES = [
  {
    label: 'SOL — Solana',
    sub: 'Established · rank #7',
    input: 'SOL',
    address: 'So11111111111111111111111111111111111111112',
  },
  {
    label: 'JUP — Jupiter',
    sub: 'Mid-cap · rank #81',
    input: 'JUP',
    address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  },
  {
    label: 'BONK — Bonk',
    sub: 'Higher risk · memecoin',
    input: 'BONK',
    address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  },
]

const PIPELINE = [
  'Resolve input',
  'Market data',
  'Solana onchain',
  'Holders & mint',
  'Verify numbers',
  'Score & memo',
]

function download(filename: string, text: string, type = 'text/markdown'): void {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function MetricRow({
  metric,
  value,
  unit,
  source,
  fetchedAt,
}: {
  metric: string
  value: string
  unit: string
  source?: string
  fetchedAt?: string
}) {
  return (
    <tr className="border-b last:border-0">
      <td className="py-2 pr-2 font-medium">{metric}</td>
      <td className="py-2 pr-2 text-right font-mono">
        {value} <span className="text-xs text-muted-foreground">{unit}</span>
      </td>
      <td className="hidden py-2 pr-2 text-xs text-muted-foreground sm:table-cell">
        {source ? <code className="break-all">{source}</code> : '—'}
      </td>
      <td className="hidden py-2 text-right text-xs text-muted-foreground md:table-cell">
        {fetchedAt ? timeAgo(fetchedAt) : '—'}
      </td>
    </tr>
  )
}

export default function App() {
  const [input, setInput] = useState('')
  const [hint, setHint] = useState('')
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [result, setResult] = useState<DueDiligenceResult | null>(null)
  const [trace, setTrace] = useState<RunTrace | null>(null)
  const [showTrace, setShowTrace] = useState(false)
  const [copied, setCopied] = useState(false)
  const [fromCache, setFromCache] = useState(false)
  const queryClient = useQueryClient()
  const logsEndRef = useRef<HTMLDivElement>(null)

  // Debounced input hint (300ms): address vs ticker, no API call.
  useEffect(() => {
    const t = setTimeout(() => {
      const v = input.trim()
      if (!v) return setHint('')
      if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) setHint('Looks like a Solana mint address.')
      else setHint(`Will search CoinGecko for "${v}".`)
    }, 300)
    return () => clearTimeout(t)
  }, [input])

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [logs])

  const mutation = useMutation({
    mutationFn: async (q: string) => {
      const cached = queryClient.getQueryData<RunOutcome>(['investigation', q.toUpperCase()])
      if (cached) {
        setFromCache(true)
        setLogs([])
        setResult(cached.result)
        setTrace(cached.trace)
        return cached
      }
      setFromCache(false)
      setLogs([])
      setResult(null)
      setTrace(null)
      const outcome = await runDueDiligenceBrowser(q, (entry) =>
        setLogs((prev) => [...prev, entry]),
      )
      queryClient.setQueryData(['investigation', q.toUpperCase()], outcome)
      return outcome
    },
    onSuccess: (outcome) => {
      setResult(outcome.result)
      setTrace(outcome.trace)
    },
  })

  const run = useCallback(
    (q: string) => {
      const query = q.trim()
      if (!query || mutation.isPending) return
      mutation.mutate(query)
    },
    [mutation],
  )

  const memoMd = useMemo(() => (result ? buildMemoMarkdown(result) : ''), [result])
  const running = mutation.isPending
  const error = mutation.isError ? (mutation.error as Error) : null

  const stepStatus = (step: string): 'done' | 'running' | 'pending' | 'failed' => {
    const entries = logs.filter((l) => l.step === step || l.step.startsWith(step.split(' ')[0]))
    const last = logs.filter((l) => l.step === step).at(-1)
    if (last?.status === 'done') return 'done'
    if (last?.status === 'failed') return 'failed'
    if (last?.status === 'running') return 'running'
    if (entries.length > 0) return 'running'
    return 'pending'
  }

  const verdictBadge =
    result?.verdictTone === 'good' ? (
      <Badge variant="success">
        <ShieldCheck className="mr-1 size-3" /> Lower risk signals
      </Badge>
    ) : result?.verdictTone === 'bad' ? (
      <Badge variant="destructive">
        <ShieldAlert className="mr-1 size-3" /> Elevated risk signals
      </Badge>
    ) : (
      <Badge variant="warning">
        <AlertTriangle className="mr-1 size-3" /> Mixed signals
      </Badge>
    )

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Token Due-Diligence Agent
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Give it a Solana ticker or token address. The agent investigates price, liquidity,
              holders and security flags on its own — then writes a memo where every number links to
              the live data it came from.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">Solana</Badge>
            <Badge variant="secondary">CoinGecko API</Badge>
            <Badge variant="secondary">Mastra workflow</Badge>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <Card>
          <CardHeader>
            <CardTitle>Investigate a token</CardTitle>
            <CardDescription>
              Type a ticker (e.g. SOL) or paste a Solana mint address. No sign-up, no API key needed
              — the free CoinGecko API powers the market data.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault()
                run(input)
              }}
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Token ticker or Solana mint address"
                  className="pl-9"
                  placeholder="SOL, JUP, BONK, or a mint address…"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={running}
                  data-testid="token-input"
                />
              </div>
              <Button type="submit" disabled={running || !input.trim()} data-testid="run-button">
                {running ? (
                  <>
                    <Loader2 className="animate-spin" /> Investigating…
                  </>
                ) : (
                  <>
                    <Play /> Investigate
                  </>
                )}
              </Button>
            </form>
            {hint && !running && <p className="text-xs text-muted-foreground">{hint}</p>}
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Try an example
              </p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((ex) => (
                  <Button
                    key={ex.input}
                    variant="outline"
                    size="sm"
                    disabled={running}
                    onClick={() => {
                      setInput(ex.input)
                      run(ex.input)
                    }}
                    title={ex.address}
                  >
                    {ex.label}
                    <span className="text-muted-foreground">· {ex.sub}</span>
                  </Button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {error && (
          <Card className="border-destructive" data-testid="error-panel">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <XCircle /> The investigation failed
              </CardTitle>
              <CardDescription>{error.message}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Nothing was invented to fill the gap. Check the spelling, wait a minute if the free
                API is rate-limited, then try again.
              </p>
              <Button className="mt-3" variant="outline" onClick={() => run(input)}>
                Retry
              </Button>
            </CardContent>
          </Card>
        )}

        {(running || logs.length > 0) && (
          <Card data-testid="pipeline-panel">
            <CardHeader>
              <CardTitle>Agent pipeline</CardTitle>
              <CardDescription>
                Live log — each step shows what the agent is doing and which endpoint it calls.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ol className="grid gap-2 sm:grid-cols-3">
                {PIPELINE.map((step) => {
                  const st = stepStatus(step)
                  return (
                    <li
                      key={step}
                      className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      {st === 'done' ? (
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                      ) : st === 'running' ? (
                        <Loader2 className="size-4 shrink-0 animate-spin text-amber-600" />
                      ) : st === 'failed' ? (
                        <XCircle className="size-4 shrink-0 text-destructive" />
                      ) : (
                        <span className="size-4 shrink-0 rounded-full border" />
                      )}
                      <span className={st === 'pending' ? 'text-muted-foreground' : ''}>
                        {step}
                      </span>
                    </li>
                  )
                })}
              </ol>
              <div className="max-h-64 overflow-y-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">
                {logs.length === 0 && <p className="text-muted-foreground">Starting…</p>}
                {logs.map((l) => (
                  <p key={l.id}>
                    <span className="text-muted-foreground">
                      [{l.fetchedAt?.slice(11, 19) ?? '--:--:--'}]
                    </span>{' '}
                    <span className="font-semibold">{l.step}</span> — {l.detail}
                    {l.endpoint && <span className="text-muted-foreground"> · {l.endpoint}</span>}
                  </p>
                ))}
                <div ref={logsEndRef} />
              </div>
            </CardContent>
          </Card>
        )}

        {result && (
          <div className="space-y-6" data-testid="memo-panel">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-3">
                    {result.image && (
                      <img src={result.image} alt="" className="size-8 rounded-full" />
                    )}
                    {result.name} ({result.symbol})
                  </CardTitle>
                  {verdictBadge}
                </div>
                <CardDescription>
                  Score {result.score}/100 · {result.verdict}
                  {fromCache && ' · shown from cache (fetched within the last 2 minutes)'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {result.narrative.map((para, i) => (
                  <p key={i} className="text-sm leading-relaxed">
                    {para}
                  </p>
                ))}
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => download(`${result.symbol}-due-diligence-memo.md`, memoMd)}
                  >
                    <Download /> Download memo (.md)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(memoMd)
                      setCopied(true)
                      setTimeout(() => setCopied(false), 2000)
                    }}
                  >
                    <Copy /> {copied ? 'Copied!' : 'Copy memo'}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setShowTrace((v) => !v)}>
                    <FlaskConical /> {showTrace ? 'Hide trace' : 'Show agent trace'}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Key metrics</CardTitle>
                  <CardDescription>
                    Every number shows its source and when it was fetched.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="pb-2 font-medium">Metric</th>
                        <th className="pb-2 text-right font-medium">Value</th>
                        <th className="hidden pb-2 font-medium sm:table-cell">Source</th>
                        <th className="hidden pb-2 text-right font-medium md:table-cell">
                          Fetched
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <MetricRow
                        metric="Price"
                        value={fmtUsd(result.market?.currentPrice ?? result.onchain?.priceUsd, 4)}
                        unit="USD"
                        source="GET /coins/markets"
                        fetchedAt={result.generatedAt}
                      />
                      <MetricRow
                        metric="Market cap"
                        value={fmtUsdFull(result.market?.marketCap ?? result.onchain?.marketCapUsd)}
                        unit="USD"
                        source="GET /coins/markets"
                        fetchedAt={result.generatedAt}
                      />
                      <MetricRow
                        metric="24h volume"
                        value={fmtUsdFull(result.market?.totalVolume ?? result.onchain?.volume24h)}
                        unit="USD"
                        source="GET /coins/markets"
                        fetchedAt={result.generatedAt}
                      />
                      <MetricRow
                        metric="24h change"
                        value={fmtPct(result.market?.priceChange24h)}
                        unit=""
                        source="GET /coins/markets"
                        fetchedAt={result.generatedAt}
                      />
                      <MetricRow
                        metric="30d change"
                        value={fmtPct(result.chart?.change30dPct)}
                        unit=""
                        source="GET /coins/{id}/market_chart"
                        fetchedAt={result.generatedAt}
                      />
                      <MetricRow
                        metric="Market cap rank"
                        value={
                          result.market?.marketCapRank ? `#${result.market.marketCapRank}` : 'n/a'
                        }
                        unit=""
                        source="GET /coins/markets"
                        fetchedAt={result.generatedAt}
                      />
                      <MetricRow
                        metric="Top pool liquidity"
                        value={fmtUsdFull(result.onchain?.topPools[0]?.liquidityUsd)}
                        unit="USD"
                        source={
                          result.onchain?.source === 'coingecko-onchain'
                            ? 'GET /onchain (CoinGecko)'
                            : 'api.geckoterminal.com'
                        }
                        fetchedAt={result.onchain?.fetchedAt}
                      />
                      <MetricRow
                        metric="Top pool"
                        value={
                          result.onchain?.topPools[0]
                            ? `${result.onchain.topPools[0].pair} (${result.onchain.topPools[0].dex})`
                            : 'n/a'
                        }
                        unit=""
                        source="top pools"
                        fetchedAt={result.onchain?.fetchedAt}
                      />
                      <MetricRow
                        metric="Top-10 holder share"
                        value={
                          result.holders?.top10SharePct != null
                            ? `${result.holders.top10SharePct.toFixed(2)}%`
                            : 'n/a'
                        }
                        unit="of supply"
                        source="Solana RPC getTokenLargestAccounts"
                        fetchedAt={result.holders?.fetchedAt}
                      />
                      <MetricRow
                        metric="Mint authority"
                        value={
                          result.mint?.available
                            ? result.mint.mintAuthority
                              ? 'active'
                              : 'revoked'
                            : 'n/a'
                        }
                        unit=""
                        source="Solana RPC getAccountInfo"
                        fetchedAt={result.mint?.fetchedAt}
                      />
                      <MetricRow
                        metric="Freeze authority"
                        value={
                          result.mint?.available
                            ? result.mint.freezeAuthority
                              ? 'active'
                              : 'revoked'
                            : 'n/a'
                        }
                        unit=""
                        source="Solana RPC getAccountInfo"
                        fetchedAt={result.mint?.fetchedAt}
                      />
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Price — last 30 days</CardTitle>
                  <CardDescription>
                    Source: CoinGecko market chart · {result.chart?.points.length ?? 0} points
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <PriceChart points={result.chart?.points ?? []} />
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Risk flags</CardTitle>
                  <CardDescription>Computed by this agent from the data above.</CardDescription>
                </CardHeader>
                <CardContent>
                  {result.flags.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No flags raised.</p>
                  ) : (
                    <ul className="space-y-3">
                      {result.flags.map((f, i) => (
                        <li key={i} className="rounded-md border p-3">
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={
                                f.severity === 'high'
                                  ? 'destructive'
                                  : f.severity === 'medium'
                                    ? 'warning'
                                    : f.severity === 'low'
                                      ? 'success'
                                      : 'secondary'
                              }
                            >
                              {f.severity}
                            </Badge>
                            <span className="text-sm font-semibold">{f.title}</span>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{f.detail}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Source: <code>{f.source.endpoint}</code> · {timeAgo(f.source.fetchedAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Compared with its category</CardTitle>
                  <CardDescription>
                    {result.peers
                      ? `${result.peers.count} tokens in “${result.peers.categoryName}” (median values, fetched ${timeAgo(result.peers.fetchedAt)})`
                      : 'Category comparison unavailable.'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {result.peers ? (
                    <table className="w-full text-sm">
                      <tbody>
                        <tr className="border-b">
                          <td className="py-2">Market cap</td>
                          <td className="py-2 text-right font-mono">
                            {fmtUsd(result.market?.marketCap)}
                          </td>
                          <td className="py-2 text-right text-muted-foreground">
                            median {fmtUsd(result.peers.medianMarketCap)}
                          </td>
                        </tr>
                        <tr className="border-b">
                          <td className="py-2">24h volume</td>
                          <td className="py-2 text-right font-mono">
                            {fmtUsd(result.market?.totalVolume)}
                          </td>
                          <td className="py-2 text-right text-muted-foreground">
                            median {fmtUsd(result.peers.medianVolume24h)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2">24h change</td>
                          <td className="py-2 text-right font-mono">
                            {fmtPct(result.market?.priceChange24h)}
                          </td>
                          <td className="py-2 text-right text-muted-foreground">
                            median {fmtPct(result.peers.medianChange24h)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-sm text-muted-foreground">No peer data.</p>
                  )}
                  {result.onchain?.description && (
                    <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                      {result.onchain.description.slice(0, 400)}
                      {result.onchain.description.length > 400 ? '…' : ''}
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Sources — every number, traced</CardTitle>
                <CardDescription>
                  Generated {fmtDate(result.generatedAt)}. Cross-checks compare the same fact across
                  independent sources.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {result.sources.map((s, i) => (
                    <li
                      key={i}
                      className="flex justify-between gap-2 border-b py-1.5 last:border-0"
                    >
                      <span>{s.label}</span>
                      <span className="text-right text-xs text-muted-foreground">
                        <code>{s.endpoint}</code> · {timeAgo(s.fetchedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            {showTrace && trace && (
              <Card data-testid="trace-panel">
                <CardHeader>
                  <CardTitle className="text-lg">Agent trace</CardTitle>
                  <CardDescription>
                    Run {trace.runId} · {trace.ms ?? '—'} ms · status {trace.status}. Structured
                    local trace (no Phoenix/LangSmith key configured — see README).
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {trace.steps.map((s, i) => (
                    <div key={i} className="rounded-md border p-3 text-sm">
                      <div className="flex justify-between">
                        <span className="font-semibold">{s.name}</span>
                        <span className="text-muted-foreground">
                          {s.status} · {s.ms ?? '—'} ms
                        </span>
                      </div>
                      {s.toolCalls.map((t, j) => (
                        <p key={j} className="mt-1 font-mono text-xs text-muted-foreground">
                          {t.tool} · {t.endpoint} · {t.ms} ms · {t.status}
                          {t.detail ? ` · ${t.detail}` : ''}
                        </p>
                      ))}
                      {s.error && <p className="mt-1 text-xs text-destructive">{s.error}</p>}
                    </div>
                  ))}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      download(
                        `trace-${trace.runId}.json`,
                        JSON.stringify(trace, null, 2),
                        'application/json',
                      )
                    }
                  >
                    <Download /> Download trace (JSON)
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {!result && !running && logs.length === 0 && (
          <Card>
            <CardContent className="pt-6">
              <p className="text-sm text-muted-foreground">
                Nothing investigated yet. Pick an example above — SOL is the established token, JUP
                a mid-cap, BONK a higher-risk memecoin — and watch the agent work step by step.
              </p>
            </CardContent>
          </Card>
        )}
      </main>

      <footer className="border-t">
        <div className="mx-auto max-w-5xl space-y-2 px-4 py-6 text-xs text-muted-foreground">
          <p>
            Market data by{' '}
            <a
              className="underline"
              href="https://www.coingecko.com"
              target="_blank"
              rel="noreferrer"
            >
              CoinGecko
            </a>{' '}
            (free public API + official TypeScript SDK). Onchain DEX data by{' '}
            <a
              className="underline"
              href="https://www.geckoterminal.com"
              target="_blank"
              rel="noreferrer"
            >
              GeckoTerminal
            </a>{' '}
            (CoinGecko&rsquo;s onchain product) when no CoinGecko API key is set. Holder and mint
            data read directly from Solana mainnet via public RPC. Scores, flags and verdicts are
            computed by this agent — they are not CoinGecko fields.
          </p>
          <p>
            Not investment advice. This is a research demo: it reads public data only, never trades,
            never moves money, and never asks for a wallet.
          </p>
        </div>
      </footer>
    </div>
  )
}
