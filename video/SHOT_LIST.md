# Demo video — shot list

Final: `video/demo.mp4` — 1920×1080, 1 min 57 s, H.264 + AAC, gTTS voiceover,
burned-in subtitles (`video/demo.srt`). Script: `DEMO_SCRIPT.md`.
Build: `python3 video/build-video.py`.

| # | Time | Shot | Source |
|---|---|---|---|
| 1 | 0:00–0:19 | Title card: "Token Due-Diligence Agent — Solana × CoinGecko, every number traced to its source" | ffmpeg drawtext card |
| 2 | 0:19–0:46 | Home page, click SOL example, pipeline steps lighting up (resolve → market data → onchain → holders → verify → memo) | `video/raw/session.mp4` 0:02–0:28 |
| 3 | 0:46–1:07 | SOL memo scroll: narrative, key metrics, 30-day chart, risk flags, sources | `screenshots/02-sol-memo.png` (slow vertical scroll) |
| 4 | 1:07–1:28 | BONK pipeline running, then BONK memo scroll: thin-liquidity flag, 97% below ATH, holder concentration unknown | `video/raw/session.mp4` 1:48–2:00 + `screenshots/04-bonk-memo.png` scroll |
| 5 | 1:28–1:46 | Eval card: "EVAL: 10/10 TOKENS PASSED" + per-token scores | ffmpeg drawtext card |
| 6 | 1:46–1:57 | Closing card: project name + GitHub URL | ffmpeg drawtext card |

## Verification

- `ffprobe video/demo.mp4`: 1920×1080, h264 + aac, duration 116.99 s.
- Frames checked at 0:05 (title), 0:30 (pipeline), 0:55 (SOL memo + subtitles),
  1:35 (eval card), 1:52 (closing card) — all render correctly; subtitles legible.
- Voiceover numbers match the footage: SOL $59.63 / mcap $35.42B / 30d −30.5% /
  top pool MONERO/SOL $1.90B liquidity; BONK $0.00000189 / mcap $0.17B / 30d −33.0% /
  top pool Bonk/USDC $0.19M; eval 10/10 from `eval-report.json`.

## How the footage was captured (reproducible)

1. `Xvfb :99 -screen 0 1280x900x24`
2. `node scripts/record-demo.mjs` (headed Chromium under Xvfb, ffmpeg x11grab
   records `:99` to `video/raw/session.mp4`; drives SOL then BONK).
3. `python3 video/build-video.py` (gTTS voiceover per segment, cards, concat,
   burned-in subtitles).

Notes: Playwright's built-in video capture writes no file in this VM (its
screencast produces nothing — verified with a minimal probe), so the Xvfb +
x11grab path was used instead. Edge TTS (ElevenLabs-class neural voice) is
unusable here — the egress proxy's MITM strips the `Connection` header from
the WebSocket 101 handshake, so edge-tts fails; gTTS (plain HTTPS) works.
