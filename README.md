# Token Due-Diligence Agent

> Give it a Solana ticker or token address. The agent investigates price, liquidity, holders and security flags **on its own** — then writes a due-diligence memo where **every number links to the live data it came from**.

Built for the **CoinGecko Long Tail hackathon** (AI Agents track, Solana). One project, one track, built from scratch during the hackathon window.

![SOL memo screenshot](screenshots/02-sol-memo.png)

## What it does

1. **You type a ticker or paste a Solana mint address** (e.g. `SOL`, `JUP`, `BONK`, or any mint address). Three one-click examples are provided: an established token (SOL), a mid-cap (JUP), and a higher-risk memecoin (BONK).
2. **The agent runs a visible pipeline** — resolve → market data → Solana onchain → holders & mint → verify → memo — with a live log of every step and endpoint.
3. **It cross-checks the same fact across independent sources** (CoinGecko markets vs GeckoTerminal vs Solana RPC, plus Birdeye/Vybe when keys are set) and records agreement or disagreement instead of trusting one source.
4. **It writes a structured memo**: summary, key metrics (price, market cap, liquidity, volume, pool age, top-10 holder share, mint/freeze authority), category comparison, risk flags, and a verdict — with a source (endpoint + fetch time) on **every** number.
5. **You can download the memo (.md) and the full agent trace (.json)**.

No sign-up. No API key needed. No trading, no wallet, no real money — read-only research.

## How it works

```
Input ──► resolve ──► fetch-market ──► fetch-onchain ──► fetch-holders ──► verify ──► score & memo
           (search)    (markets,       (token + top     (mint authority   (cross-check   (deterministic
                        chart, peers)   pools)           + largest        price/supply/   scoring +
                                                     holders via RPC)  authorities)    template memo)
```

- **Agent framework: Mastra** (`@mastra/core` Workflow, `createWorkflow` + `createStep` with typed Zod schemas and retries). The workflow is the orchestration in Node; the browser runs the *same* pipeline functions through a sequential runner (`src/lib/browserAgent.ts`) because `@mastra/core` needs Node builtins (fs, async_hooks) and cannot be bundled for the browser. One logic, two runtimes — see `src/lib/pipeline.ts`.
- **Deterministic by default.** The pipeline needs no LLM: scoring and narrative are data-driven templates. An optional LLM narrative node exists in the CLI behind `OPENAI_API_KEY` (it only rewords the fetched numbers — it can never invent one).
- **Verification, not trust.** The `verify` step compares price across CoinGecko markets / onchain / Birdeye, supply across CoinGecko / onchain / Solana RPC, and mint authority across RPC / CoinGecko onchain / Birdeye. Disagreements are flagged in the memo.
- **Scoring is the agent's own computation** (start 100, deduct for active mint/freeze authority, holder concentration, thin liquidity, young pools, low volume, high FDV/mcap, steep drawdowns). It is **not** a CoinGecko field — the UI and memo say so.

## How CoinGecko API is used

All market data comes from the **CoinGecko API via the official TypeScript SDK** (`@coingecko/coingecko-typescript`, `new Coingecko({ demoAPIKey?, environment: 'demo' })`). Method names were verified against the SDK's type definitions and the CoinGecko Docs MCP (`search_coingecko_api`).

| Endpoint (SDK method) | Used for |
|---|---|
| `GET /search` (`client.search.get`) | Resolve a ticker to a CoinGecko id (and Solana contract address) |
| `GET /coins/markets` (`client.coins.markets.get`) | Price, market cap, FDV, 24h volume, 24h change, rank, supplies, ATH |
| `GET /coins/{id}/market_chart` (`client.coins.marketChart.get`) | 30-day price history → 30d change, volatility, range (Lightweight Charts) |
| `GET /coins/{id}` (`client.coins.getID`) | Categories + Solana contract address |
| `GET /coins/categories` (`client.coins.categories.get`) | Map category names → category ids for the peer comparison |
| `GET /coins/markets?category=` | Peer medians (market cap, volume, 24h change) for the token's category |
| `GET /onchain/networks/solana/tokens/{address}/info` (`client.onchain…info.get`) | Token info: mint/freeze authority, holder distribution (Beta), GT score — **only when a Demo/Pro key is set** |
| `GET /onchain/networks/solana/tokens/{address}` (`…tokens.getAddress`) | Onchain token market data + top pools — **only when a key is set** |

**Keyless operation is real — with two verified quirks:**
- The **official SDK refuses keyless use** unless the demo header is explicitly omitted per request (`{ headers: { 'x-cg-demo-api-key': null } }`). This is verified in the SDK source (`validateHeaders`) and implemented in `src/lib/coingecko.ts` (`keylessOpts()`).
- **CoinGecko `/onchain/*` returns 401 without a key** (verified live 2026-12-10). The CoinGecko Agent Skill prescribes the fallback we use: **GeckoTerminal** (`api.geckoterminal.com/api/v2`, CoinGecko's own onchain/DEX product, no key) with the same path minus `/onchain`. When a key *is* set, the SDK onchain endpoints are used instead.

**Rate limits & caching:** free tier is low, so all CoinGecko calls go through a serialised queue (≥900 ms gap), an in-memory cache (TTL 120 s), and TanStack Query in the UI (stale-while-revalidate, dedupe, retry). Every response is validated at runtime with **Zod** before use.

**Attribution:** "Data by CoinGecko" with a link appears in the app footer, on every memo, and in the README. Scores, flags and verdicts are the agent's own — never presented as CoinGecko data.

## How Solana is used

- **Network id `solana`** on every onchain path (`/onchain/networks/solana/...`, GeckoTerminal `/networks/solana/...`).
- **Holder concentration + mint/freeze authority** are read **directly from Solana mainnet** with `@solana/web3.js` (`Connection.getTokenLargestAccounts`, `getAccountInfo` + SPL Token mint-layout parsing) against public RPCs (mainnet-beta → publicnode → Ankr → OnFinality, with 429 backoff). Read-only: the agent never signs, never sends a transaction, never asks for a wallet.
- **Top pools** (DEX, pair, liquidity, volume, pool age) come from the Solana onchain data above.
- The wrapped-SOL mint `So11111111111111111111111111111111111111112` is one of the three demo examples.

## Optional enrichments (all key-gated, graceful degradation)

| Provider | Env var | What it adds | Without the key |
|---|---|---|---|
| CoinGecko Demo/Pro key | `COINGECKO_API_KEY` / `VITE_COINGECKO_API_KEY` | Onchain endpoints via SDK + higher rate limits | GeckoTerminal fallback, everything still works |
| Birdeye | `VITE_BIRDEYE_API_KEY` | Price + token-security cross-check | Skipped, logged |
| Vybe | `VITE_VYBE_API_KEY` | Top-holders cross-check | Skipped, logged |
| Helius DAS | `HELIUS_API_KEY` | `getAsset` cross-check (supply, authorities) — **CLI only**, a key must never ship in a browser bundle | Skipped, logged |
| OpenAI | `OPENAI_API_KEY` | LLM narrative draft from the fetched numbers — **CLI only** | Deterministic template narrative |
| Sentry | `VITE_SENTRY_DSN` | Error tracking in the web app | No-op, errors go to console + UI |
| Phoenix / LangSmith | — | Remote agent tracing — **not wired** (no key available); the app records a full structured local trace instead (steps, tool calls, latencies, errors), shown in the Trace panel and downloadable as JSON | Local trace (always on) |

Dune was considered and deliberately **not** added: CoinGecko + GeckoTerminal + Solana RPC already cover every memo field.

## Setup

Requirements: Node.js 20+ (developed on Node 24), npm.

```bash
git clone https://github.com/roxy4798/solana-token-due-diligence-agent.git
cd solana-token-due-diligence-agent
npm ci
cp .env.example .env   # optional — only if you have keys; the app runs keyless
npm run dev            # → http://localhost:5173
```

Production build:

```bash
npm run build          # tsc + vite build → dist/
npm run preview        # → http://127.0.0.1:4173
```

CLI agent (same pipeline, prints a memo; `--json` also prints the trace):

```bash
node scripts/due-diligence.mjs SOL --out examples/SOL-memo.md
node scripts/due-diligence.mjs JUP --json
```

Tests:

```bash
npm test               # Vitest unit tests (scoring, Zod validation, memo citations)
npm run test:live      # Live Mastra workflow test vs the real CoinGecko API (~30s)
npm run test:e2e       # Playwright: SOL memo flow + honest error flow (needs preview server)
npm run eval           # Eval harness: 10 tokens, checks every memo number vs its source
npm run lint           # Biome check
npm run smoke          # Live reachability check for every data source
```

## Evaluation (agent eval — round 4)

`scripts/eval.mjs` runs the real agent on **10 test tokens** (SOL, JUP, BONK, WIF, POPCAT, PYTH, RAY, ORCA, HNT, RENDER) and checks, per token: the run completes; the score is 0–100; every memo number matches the same run's data exactly; price/market-cap agree with an **independent fresh fetch** of `/coins/markets` (tolerances 15%/10% — live markets move); every metric row cites a source endpoint + timestamp; no `undefined`/`NaN` in the memo.

Result (live, 2026-12-10 — see `eval-report.json` for the full per-token report):

> **EVAL RESULT: 10/10 tokens passed (SOL 85, JUP 100, BONK 85, WIF 95, POPCAT 95, PYTH 90, RAY 95, ORCA 70, HNT 55, RENDER 45).**
> Every check passed on every token: run completes, score in 0–100, memo numbers match the same run's data exactly, price and market cap agree with an independent fresh `/coins/markets` fetch (measured diffs ≤0.13% across all tokens — well inside the 15%/10% tolerances), every metric row cites a source endpoint + timestamp, no `undefined`/`NaN` anywhere in the memos.
> One harness bug found and fixed during the run: the first attempt failed all 10 tokens because the harness read `market_cap` (snake_case) from the agent's camelCase JSON (`marketCap`) — an eval bug, not an agent bug; after the one-line fix the same agent output passed 10/10. Reproduce: `npm run eval`.

<!-- EVAL-RESULT -->

## Skills & libraries used

**Agent skills (used during the build, per the CoinGecko Agent Skill's rules):**
- **CoinGecko Agent Skill** (`coingecko/skills`, installed via `npx skills add coingecko/skills -g -y`) — read the live docs per request; its rules drove the keyless/GeckoTerminal fallback and the "never state a market figure from memory" discipline.
- **CoinGecko Docs MCP** (`https://docs.coingecko.com/mcp`) — verified SDK setup and the onchain token-info endpoint (incl. holder `distribution_percentage`) via `search_coingecko_api` / `tools/list` over JSON-RPC.
- **CoinGecko MCP server** (`https://mcp.pro-api.coingecko.com/mcp`) — attempted; requires a Pro API key for live-data tools, so the build uses the Docs MCP + SDK instead (documented in `BUILD_REPORT.md`).
- **web3-research-mcp** (`aaronjmars/web3-research-mcp`, reference only) — its pipeline shape (research plan → multi-source collection → status tracking → structured report) is the model for this agent's collect → verify → memo pipeline. Its `coingecko-data` / `coingecko-search` tools confirm the free-tier approach.
- **Mastra skills** (`mastra-ai/skills`) — consulted for Mastra Workflow conventions (steps, retries, state).

**Libraries (in `package.json`):**

| Library | Why it is here | What improved because of it |
|---|---|---|
| `@coingecko/coingecko-typescript` (official SDK) | Primary CoinGecko client | Typed, maintained client instead of hand-rolled fetch; forced the keyless-header fix to be explicit |
| `@mastra/core` | Agent framework (Workflow) | Typed steps, retries, state passing, run observability — the pipeline is a real workflow, not a script |
| `@solana/web3.js` | Direct Solana reads (foundation of `solana-agent-kit`) | Real holder/mint data from mainnet; `solana-agent-kit` itself was **not** bundled — it needs a wallet + LLM and is built for transacting agents, while this agent is read-only |
| `zod` | Runtime validation of every API response | A mistyped/missing field fails loudly instead of rendering a wrong number |
| `@tanstack/react-query` | UI data layer | Stale-while-revalidate, dedupe, retry for investigations |
| `lightweight-charts` | 30-day price chart | Real TradingView charting on live market-chart data |
| `tailwindcss` + shadcn-style components (`class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`) | Accessible, composable UI | Consistent, keyboard-accessible UI without a bespoke CSS system |
| `@sentry/react` | Error tracking (DSN-gated) | Production errors are captured when a DSN is configured; zero effect without one |
| `helius-sdk` | Helius DAS cross-check (CLI only) | Independent authority/supply check when a key exists |
| `vitest`, `@playwright/test` | Unit + E2E tests | The main flow is verified against live data, not mocks |
| `@biomejs/biome` | Linter + formatter | Consistent code; CI runs `biome check` |
| `vite`, `react`, `typescript` | App stack | `npm run dev` / `build` / `preview` |

**Video stack** (demo video, see `video/`): Remotion (programmatic React video), Playwright screen capture of the real app, ffmpeg, local TTS voiceover — details in `video/README.md` and `BUILD_REPORT.md`.

**Deliberately not used (with reasons):** LangGraph (installed, then removed — Mastra's Workflow API is more ergonomic TypeScript for this linear pipeline; keeping two agent frameworks was forbidden by the brief); ElizaOS (multi-agent OS, overkill for a deterministic pipeline); Vercel AI SDK (no LLM endpoint in the browser app — step streaming is done via the workflow's own progress events); Raydium/Meteora/Orca SDKs (no DEX interaction; pool data comes from CoinGecko/GeckoTerminal); Anchor/Trident (no onchain program in this project); Dune (no new memo field).

## Screenshots

All screenshots are from the real app running against live data (Playwright, `scripts/screenshots.mjs`):

| File | Shows |
|---|---|
| `screenshots/01-home.png` | Home / empty state |
| `screenshots/02-sol-memo.png` | Full SOL memo (score, narrative, metrics, chart) |
| `screenshots/03-sol-metrics-chart.png` | Metrics table + 30-day chart |
| `screenshots/04-bonk-memo.png` | BONK memo (higher-risk example) |

## Demo video

`video/demo.mp4` — **1920×1080, 1 min 57 s** (ffprobe-verified, under the 3-minute limit), H.264 + AAC. Real app footage only: a live screen recording of the agent investigating SOL and BONK (Xvfb + ffmpeg x11grab, `scripts/record-demo.mjs`), plus slow scrolls through the real SOL/BONK memos from `screenshots/`. Voiceover (gTTS) + burned-in subtitles (`video/demo.srt`). Script: `DEMO_SCRIPT.md`. Shot list: `video/SHOT_LIST.md`. Rebuild: `python3 video/build-video.py` (needs `video/raw/session.mp4`; TTS audio is cached in `video/work/`).

Why not Remotion: Remotion needs its own browser download, which hits the same CDN timeouts as the Playwright Chromium download in this VM — so the documented ffmpeg fallback was used instead (real footage + ffmpeg assembly + TTS voiceover), which is the sanctioned fallback.

## Project structure

```
src/
  lib/
    coingecko.ts    # Official SDK client + cache/rate-limit queue + Zod validation
    onchain.ts      # CoinGecko onchain (keyed) / GeckoTerminal (keyless) Solana data
    solanaRpc.ts    # @solana/web3.js: mint authority + largest holders (read-only)
    crosscheck.ts   # Optional Birdeye / Vybe cross-checks (key-gated)
    pipeline.ts     # Framework-free pipeline steps (resolve → verify → score)
    agent.ts        # Mastra Workflow wrapping the pipeline steps (Node)
    browserAgent.ts # Sequential browser runner over the same steps
    scoring.ts      # Deterministic risk scoring (pure, unit-tested)
    memo.ts         # Template narrative + Markdown memo export
    validate.ts     # Zod schemas for every external response
    trace.ts        # Structured local run tracing
    sentry.ts       # Sentry init (DSN-gated)
  components/
    ui/             # shadcn-style Button, Card, Badge, Input
    PriceChart.tsx  # Lightweight Charts 30-day chart
  App.tsx           # Input, pipeline log, memo, metrics, flags, peers, trace
scripts/
  due-diligence.mjs # CLI agent (same pipeline; + Helius + optional OpenAI narrative)
  eval.mjs          # 10-token eval harness (numbers vs sources, no hallucinations)
  smoke-test.mjs    # Live reachability check for every data source
  screenshots.mjs   # Playwright screenshot capture from the live app
  record-demo.mjs   # Xvfb + ffmpeg x11grab screen recording of the live app
  local-proxy.mjs   # Local no-auth forward proxy (VM test tooling only; injects
                    # egress-proxy auth from env at runtime, never committed)
  proxy.mjs         # Shared Chromium proxy args for Playwright scripts
video/
  demo.mp4          # Final demo video (1920×1080, 1:57)
  demo.srt          # Burned-in subtitles (also kept as a file)
  SHOT_LIST.md      # Shot list + verification + capture notes
  build-video.py    # Reproducible video assembly (gTTS + ffmpeg)
  raw/session.mp4   # Raw Xvfb screen recording (168 s, 1280×900)
  work/             # TTS audio + intermediate segments (rebuildable)
test/               # Vitest unit + live workflow tests
e2e/                # Playwright E2E (main flow + honest error flow)
```

## Limitations (honest)

- **Public Solana RPCs rate-limit this environment** (`getTokenLargestAccounts` returns 429 on all four public endpoints at times). When that happens the memo says "holder concentration unknown" instead of guessing; with a CoinGecko Demo key, holder distribution comes from onchain token info instead.
- **GeckoTerminal is occasionally slow/empty** for top pools (observed once during the build); the memo reports `n/a` for pool fields rather than inventing them.
- **Free CoinGecko tier is rate-limited**: the app queues and caches, but back-to-back investigations of many tokens will be slow by design.
- **No real-time push**: data is fetched per investigation, not streamed (a request-based due-diligence agent has no live-streaming part — documented in `BUILD_REPORT.md`).
- The video voiceover uses local TTS (no ElevenLabs key was available); the script and subtitles are in `video/`.

## License

MIT. Market data © CoinGecko. This project is not affiliated with CoinGecko, Solana, or Mastra.
