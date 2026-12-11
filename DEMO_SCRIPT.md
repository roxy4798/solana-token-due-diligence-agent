# Demo Script — Token Due-Diligence Agent (≤3 minutes)

> Narration + clicks for the demo video. Total target: ~2:45.
> Problem → live data → action/insight → proof in numbers.

## 0:00–0:20 — The problem (intro card + voiceover)

**On screen:** Title card: "Token Due-Diligence Agent — Solana × CoinGecko".
**Say:**
> "Every day, hundreds of new tokens launch on Solana. Most investors check a price — and stop there. But price tells you nothing about who owns the token, whether the supply can be inflated, or whether anyone can actually sell. This agent does the homework for you."

## 0:20–0:50 — The ask (home screen, type SOL)

**On screen:** Home screen. Click the **SOL — Solana** example.
**Say:**
> "Give it any ticker or token address. I'll investigate Solana — the established token. Watch the pipeline: the agent resolves the token, pulls market data, reads the Solana pools, checks the largest holders and the mint authority, and then — this is the important part — it cross-checks every number across independent sources before writing anything down."

## 0:50–1:30 — The agent works (pipeline log, live)

**On screen:** Pipeline steps lighting up; live log lines appearing (resolve → market → onchain → holders → verify → memo).
**Say:**
> "It's not guessing. Price comes from CoinGecko's markets endpoint. The pool data comes from GeckoTerminal on Solana. Holders and mint authority are read straight from Solana mainnet. And the verify step compares the same fact across sources — price agreed within 0.3 percent, and it noticed that CoinGecko's total supply and the onchain supply measure different things, so it says so instead of crying wolf."

## 1:30–2:10 — The memo (scroll through SOL memo)

**On screen:** Scroll the memo: score 85/100, narrative, metrics table with sources, 30-day chart, risk flags.
**Say:**
> "Here's the memo. Score 85 out of 100. Solana trades around sixty dollars sixty-five, market cap thirty-six billion, down about thirty percent over thirty days. The mint authority is revoked — nobody can print more. And every number has its source and fetch time next to it, so you can check the agent's work."

## 2:10–2:35 — The contrast (BONK)

**On screen:** Click **BONK — Bonk**. Memo appears with a lower score and more flags.
**Say:**
> "Now the same agent on Bonk, a memecoin. Same pipeline, same rules — different facts. Lower score, more flags, same citations. The agent doesn't change its mind about what counts as risky; the data does."

## 2:35–2:50 — Proof (eval results)

**On screen:** Eval report card: "10/10 tokens — every memo number matched its source".
**Say:**
> "And we don't ask you to trust the demo. Our eval harness ran the agent on ten tokens and checked every number in every memo against its source and against a fresh independent fetch. Ten out of ten passed. No hallucinated numbers."

## 2:50–3:00 — Close

**On screen:** Footer attribution + GitHub URL.
**Say:**
> "Token Due-Diligence Agent. Live CoinGecko data, Solana onchain truth, and a memo you can verify line by line. Open source on GitHub."

---

## Shot list (for the video build)

| # | Shot | Source |
|---|---|---|
| 1 | Title card (Remotion) | `video/` |
| 2 | Home → click SOL example | Playwright capture, real app |
| 3 | Pipeline log running | Playwright capture, real app |
| 4 | SOL memo scroll (score, metrics, chart) | Playwright capture, real app |
| 5 | BONK memo | Playwright capture, real app |
| 6 | Eval report card | `eval-report.json` rendered |
| 7 | Closing card + GitHub URL | Remotion |
