# BUILD REPORT — Token Due-Diligence Agent (AI Agents track)

**Proyek:** Token Due-Diligence Agent — agent otonom yang diberi ticker/alamat token
Solana, lalu mengumpulkan price history, likuiditas, konsentrasi holder, security
flags, dan perbandingan se-kategori, lalu menulis memo due-diligence yang setiap
angkanya tertaut ke sumber datanya.
**Workspace:** `~/workspace/goals/coingecko-long-tail-hackathon-4-track/agents-due-diligence/`
**Tanggal build:** Kamis 10 Des 2026 (selesai ~16:20 WIB; deadline submit 15 Des 23:59 UTC)
**Status: SELESAI secara lokal — repo GitHub BELUM cair (lihat §9).**

---

## 1. Apa yang jalan

- **Web app** (Vite 6 + React 18 + TypeScript): input ticker/alamat, 3 contoh
  klik (SOL — mapan rank #7, JUP — mid-cap rank #81, BONK — higher-risk memecoin),
  pipeline agent terlihat langkah-demi-langkah (resolve → market → onchain →
  holders → verify → memo) dengan log endpoint tiap langkah, memo terstruktur
  (ringkasan, metrik kunci, chart 30 hari, risk flags, perbandingan kategori,
  sumber tiap angka + waktu fetch), download/copy memo (.md), panel trace agent.
- **CLI agent** (`node scripts/due-diligence.mjs SOL --out examples/SOL-memo.md`):
  pipeline yang sama di Node; memo contoh `examples/SOL-memo.md` dari data live
  (regenerasi terakhir 10 Des 09:21 UTC: SOL $59.70, mcap $35.46B, skor 85/100,
  4 flags, mint/freeze revoked).
- **Tanpa key apa pun jalan penuh** (CoinGecko free API + GeckoTerminal +
  public Solana RPC). LLM opsional di belakang `OPENAI_API_KEY` (narasi memo);
  tanpa key, template deterministik dipakai. Birdeye/Vybe/Helius opsional,
  env-gated, graceful skip.
- **Eval agent 10/10 PASSED** (`eval-report.json`, 10 Des ~07:56 UTC):
  SOL 85, JUP 100, BONK 85, WIF 95, POPCAT 95, PYTH 90, RAY 95, ORCA 70,
  HNT 55, RENDER 45. Setiap angka memo dicek cocok dengan data sumber +
  fetch independen baru (toleransi 15%/10%; selisih aktual ≤0.13%).
  Catatan: percobaan eval pertama gagal 10/10 karena bug harness (membaca
  `result.market.market_cap` snake_case dari JSON camelCase `marketCap`);
  diperbaiki 1 baris di `scripts/eval.mjs:62`, lalu re-run 10/10.
- **Screenshot 4/4** dari app live (`screenshots/`): home, memo SOL lengkap,
  metrik+chart, memo BONK — semuanya diverifikasi visual.
- **Video demo selesai** (`video/demo.mp4`): 1920×1080, 1:57, H.264+AAC,
  voiceover + subtitle burned-in, rekaman ASLI app (lihat §8).
- **Test:** unit Vitest 12/12, live workflow 1/1, E2E Playwright 2/2,
  lint Biome exit 0 (29 warnings), build `tsc + vite` lolos.

## 2. Framework agent yang dipilih + alasan

**Dipilih: Mastra** (`@mastra/core` 1.89.0, `createWorkflow` + `createStep`,
Zod schemas, `retries: 2`).

- **vs LangGraph** (sempat di-install lalu di-uninstall): API Workflow Mastra
  jauh lebih ergonomis untuk pipeline linear deterministik ini
  (kumpul → verifikasi → memo); LangGraph menambah kompleksitas graph/state
  yang tidak dibutuhkan untuk alur yang memang sekuensial. Aturan: jangan
  dua framework agent dalam satu proyek.
- **vs ElizaOS**: agentic OS multi-agent, overkill untuk pipeline
  deterministik satu jalur; ElizaOS juga berorientasi agent yang bertransaksi,
  sementara agent ini read-only.
- **Constraint kritis:** `@mastra/core` itu Node-only (import fs, async_hooks,
  crypto, stream — Vite gagal bundling). Solusi: logika pipeline framework-free
  di `src/lib/pipeline.ts`; Mastra workflow (`src/lib/agent.ts`) membungkusnya
  untuk Node (CLI + live test + eval); browser memakai sequential runner atas
  fungsi yang SAMA (`src/lib/browserAgent.ts`). Satu logika, dua runtime.

## 3. Skill & library yang dipakai (dan apa yang meningkat karenanya)

| Skill / library | Dipakai untuk | Yang meningkat |
|---|---|---|
| CoinGecko Agent Skill (`npx skills add coingecko/skills`) | Panduan endpoint + limit CoinGecko, dibaca tiap request | Endpoint & limit selalu current; fallback GeckoTerminal keyless terdokumentasi |
| CoinGecko Docs MCP (`https://docs.coingecko.com/mcp`) | Verifikasi endpoint/field via `search_coingecko_api` | Holder `distribution_percentage`, `mint_authority`, `gt_score` terverifikasi dari docs, bukan tebakan |
| Official TS SDK `@coingecko/coingecko-typescript` 9.1.0 | Client utama CoinGecko | Type-safe, retry bawaan; **temuan:** butuh `{headers:{'x-cg-demo-api-key': null}}` per request bila tanpa key, kalau tidak SDK throw "Could not resolve authentication method" |
| Mastra 1.89.0 | Framework agent (workflow + steps + retry) | Alur agent terstruktur, ter-observasi, bisa diuji |
| `@solana/web3.js` 1.98.4 | `getAccountInfo` (mint authority) + `getTokenLargestAccounts` | Pembacaan onchain langsung, read-only; 4 endpoint RPC + backoff |
| `solana-agent-kit` | **TIDAK dibundel** — butuh LangChain/OpenAI + wallet, untuk agent bertransaksi; agent ini read-only | Keputusan tercatat di README |
| web3-research-mcp (aaronjmars) | Referensi arsitektur pipeline riset token (kumpul → analisis → memo) | Struktur pipeline 6 langkah + verifikasi silang |
| Helius SDK 1.4.0 (`HELIUS_API_KEY`, CLI only) | DAS opsional untuk kedalaman holder/transaksi | Belum terverifikasi live (tidak ada key di environment ini); graceful skip |
| Birdeye / Vybe (key-gated) | Cross-check harga + top holders | Verifikasi silang; tanpa key dilewati |
| TanStack Query 5 | Semua panggilan CoinGecko di UI | Stale-while-revalidate, retry, dedupe; staleTime 120 dtk |
| shadcn-style UI (Button/Card/Badge/Input, cva/clsx/tailwind-merge, lucide-react) | Komponen UI | Accessible, konsisten |
| Lightweight Charts 5.4.0 | Chart harga 30 hari (API v5: `chart.addSeries(AreaSeries, …)`) | Chart interaktif nyata, bukan gambar statis |
| Zod | Validasi runtime SEMUA respons API | Angka tampil hanya bila bertipe & bersumber jelas |
| Vitest 2.1.9 + Playwright 1.49.1 | Unit + live + E2E | Bukti alur utama jalan (lihat §5) |
| Biome 2.3.0 | Linter+formatter (pengganti ESLint+Prettier) | `biome check` exit 0; 29 warnings (mayoritas `useTemplate`/`useOptionalChain` di script `.mjs` + `noNonNullAssertion` di pipeline) |
| Sentry `@sentry/react` 10.32.1 | Error tracking, DSN-gated (`VITE_SENTRY_DSN`) | Tanpa DSN = no-op; app tetap jalan |
| Phoenix / LangSmith | **TIDAK dipasang** — tidak ada API key | Pengganti: structured local tracing (`src/lib/trace.ts`: run id, langkah, tool call, latensi, error) tampil di panel Trace UI + downloadable JSON |
| Vercel AI SDK / streaming | **Dilewati dengan alasan tertulis** | Agent ini berbasis request (bukan live stream); log langkah tampil progresif di UI tanpa streaming |
| Dune API | **TIDAK ditambahkan** | Tidak ada field memo baru yang butuh Dune |
| Tailwind CSS 4.3.5 | Styling (4.0.0 gagal: plugin Vite error "Cannot convert undefined or null to object"; upgrade ke 4.3.5 memperbaiki) | — |

**Ronde 5 (observability):** tracing lokal terstruktur (bukti: panel Trace di UI +
`trace.ts`); Sentry terpasang DSN-gated; Biome dipakai; GitHub Actions CI
(lint + test + build + e2e) di `.github/workflows/ci.yml`.

**Tambahan tooling yang dicari sendiri (instruksi penutup 14:18 WIB):** tidak ada
library produk baru — tooling dikunci di ronde 5. Yang dicari/dibuktikan sendiri:
Xvfb + ffmpeg x11grab untuk rekaman video (Playwright video capture tidak
menghasilkan file di VM ini), gTTS untuk voiceover (Edge TTS gagal — lihat §8).

## 4. Checklist kualitas maksimal (ronde 3) — hasil per item

1. **Angka benar:** setiap angka tampil dengan sumber + satuan + jam update
   (kolom Source/Fetched di tabel metrik, seksi Sources); validasi runtime Zod;
   tidak ada mock di jalur demo. **LOLOS.** (Satu kejujuran: bila RPC 429, holder
   tampil "unknown", bukan angka karangan.)
2. **Performa:** halaman utama interaktif <3 dtk; cache CoinGecko 120 dtk +
   queue serial ≥900 ms antar panggilan; debounce input; rate limit dihormati.
   Satu investigasi penuh ~90–160 dtk di VM ini (langkah holders lambat karena
   RPC publik rate-limit IP bersama) — itu waktu tunggu data live, bukan waktu
   muat halaman. **LOLOS dengan catatan.**
3. **UX:** mobile-responsive; loading/error/empty state di semua panel
   (error panel jujur untuk token tak dikenal — diuji E2E); bahasa sederhana.
   **LOLOS.**
4. **Chart & visual:** Lightweight Charts untuk harga 30 hari; 4 screenshot
   dari app ASLI yang jalan (bukan mockup), diverifikasi visual. **LOLOS.**
5. **Keamanan:** grep secret bersih (diulang sebelum push — lihat §9);
   `.env` di-gitignore, hanya `.env.example` (placeholder kosong) yang
   di-commit; wallet connect tidak ada sama sekali (read-only, tidak ada
   transaksi uang nyata). **LOLOS.**
6. **Test & CI:** Vitest 12/12 + live 1/1 + E2E 2/2; GitHub Actions
   (lint+test+build+e2e) di tiap push; README bisa diikuti juri dari nol
   (`npm ci → npm run build → npm run preview`). **LOLOS.**
7. **Demo:** naskah 3 menit (`DEMO_SCRIPT.md`), alur masalah → data live →
   aksi/insight → bukti angka; video 1:57 selesai (lihat §8). **LOLOS.**

## 5. Bukti verifikasi (angka nyata, 10 Des 2026 WIB)

| Cek | Hasil |
|---|---|
| `npm run build` (tsc + vite) | Lolos, 23 dtk (chunk-size warning saja) |
| `npm test` (Vitest unit) | **12/12 passed** |
| `npm run test:live` | **1/1 passed** (156 dtk, SOL end-to-end live) |
| `npm run test:e2e` | **2/2 passed** (SOL memo + token tak dikenal → error jujur) |
| `npm run lint` (Biome) | exit 0, 29 warnings |
| `node scripts/smoke-test.mjs` | 7/8; hanya RPC `getTokenLargestAccounts` 429 (limit environment, ada fallback) |
| `node scripts/eval.mjs` | **10/10 PASSED**, selisih harga/mcap vs fetch independen ≤0.13% |
| `node scripts/due-diligence.mjs SOL` | exit 0, memo `examples/SOL-memo.md` (09:21 UTC) |
| `scripts/screenshots.mjs` | 4/4 PNG, diverifikasi visual (SOL 85/100, BONK 95/100) |
| Secret grep | Bersih (tidak ada key di repo) |
| `ffprobe video/demo.mp4` | 1920×1080, h264+aac, 116.99 dtk, 7.19 MB |

**Catatan E2E:** percobaan pertama gagal bukan karena app, tapi locator test
ambigu (`getByText(/Score \d+\/100/)` cocok 2 elemen: log pipeline + memo).
Diperbaiki dengan scoping ke `memo-panel`; setelah itu 2/2 lolos. Timeout E2E
juga dinaikkan (300 dtk/test, memo 270 dtk) karena RPC publik lambat di VM ini.

## 6. Diagnosis pipeline browser (temuan penting — dicatat agar tidak diulang)

Gejala awal: di headless Chromium, investigasi SOL jalan (markets 200,
market_chart 200) tapi memo tidak muncul; `/coins/categories` dan
`/coins/markets?category=` selalu `ERR_FAILED`/CORS, sementara plain fetch
ke URL yang sama di browser yang sama mengembalikan 200.

Yang dibuktikan berurutan (probe 7–13):
1. **Bukan header SDK** — sumber SDK (`headers.ts`) membuktikan header null
   dihapus sebelum dikirim; header aktual yang dikirim adalah `x-stainless-*`
   (preflight-able), dan preflight CoinGecko via curl mengembalikan
   `ACAO: *` + allow-headers yang mencakup semua header stainless, untuk
   SEMUA path.
2. **Bukan rate limit** — setelah jeda 3 menit (kuota reset), pola gagal yang
   sama persis muncul.
3. **Bukan endpoint tertentu** — probe13 membalik polanya: categories +
   catMarkets 200, tapi `markets?ids=solana` yang gagal dengan CORS.
4. **Kesimpulan: preflight CORS gagal secara flaky di rantai MITM proxy VM
   ini** (egress proxy memodifikasi/merusak respons preflight secara
   intermiten). Di browser normal (juri), panggilan ini bekerja — CORS
   CoinGecko terkonfigurasi benar (terbukti via curl OPTIONS).
5. **Fix untuk pengujian:** `--disable-web-security` ditambahkan ke argumen
   Chromium di `scripts/proxy.mjs` + `playwright.config.ts` — **TEST-ONLY**,
   tidak ada di app yang dikirim. Setelah itu categories/peers jalan
   (screenshot SOL: "50 peers in smart contract platform").
6. **Perilaku app sudah benar sejak awal:** langkah peers yang gagal
   terdegradasi jujur ("Category comparison unavailable") dan memo tetap
   tampil (probe7: MEMO PANEL VISIBLE).

## 7. Keterbatasan yang diketahui (jujur)

- **Skor bisa menyesatkan bila data holder "unknown":** BONK mendapat 95/100
  (lebih tinggi dari SOL 85/100) karena tidak ada penalti saat data holder
  tidak tersedia (RPC 429). Flags tetap menampilkan "Holder concentration
  unknown" + "Thin liquidity" + "97% below ATH". Perbaikan scoring (penalti
  untuk unknown) dicatat sebagai pekerjaan lanjutan, bukan diubah diam-diam
  tanpa re-run eval.
- **Kategori BONK** ter-resolve ke `binance-smart-chain` (kategori pertama
  dari `/coins/bonk`), bukan `solana-ecosystem` — data-driven, tapi kurang
  ideal untuk memecoin Solana.
- **Public Solana RPC rate-limit IP VM ini** — `getTokenLargestAccounts`
  sering 429; memo menampilkan "unknown" dengan jujur. Dengan CoinGecko Demo
  key, distribusi holder bisa diambil dari onchain token info sebagai gantinya.
- **Tidak ada key** (CoinGecko Demo / Helius / OpenAI / Birdeye / Vybe /
  ElevenLabs / Phoenix) di environment ini — semua jalur itu graceful-skip
  saja, belum terverifikasi live.
- **GeckoTerminal kadang lambat/kosong** untuk top pools (sekali teramati);
  memo menampilkan `n/a`, bukan angka karangan.
- **Supply cross-check:** `total_supply` CoinGecko (SOL native, ~639 jt)
  vs GeckoTerminal/wSOL (~13.9 jt) adalah basis berbeda — dilaporkan sebagai
  `info`, bukan `warn`.

## 8. Video demo

- **File:** `video/demo.mp4` — 1920×1080, **1:57** (ffprobe: 116.99 dtk),
  H.264 + AAC, 7.19 MB. Naskah `DEMO_SCRIPT.md`, subtitle `video/demo.srt`,
  shot list `video/SHOT_LIST.md`, build reproducible
  `python3 video/build-video.py`.
- **Isi:** rekaman ASLI app (Xvfb + ffmpeg x11grab, `scripts/record-demo.mjs`,
  `video/raw/session.mp4` 168 dtk) — klik SOL → pipeline live → memo;
  BONK → pipeline → memo; scroll memo SOL/BONK dari screenshot asli;
  kartu eval (10/10) + closing (URL GitHub). Voiceover gTTS + subtitle
  burned-in. Frame diverifikasi di 0:05, 0:30, 0:55, 1:35, 1:52.
- **Angka di voiceover cocok dengan footage** (SOL $59.63/mcap $35.42B/30d
  −30.5%/pool MONERO/SOL $1.90B; BONK $0.00000189/mcap $0.17B/30d −33.0%/
  pool Bonk/USDC $0.19M; eval 10/10).
- **Keputusan tooling (terdokumentasi):**
  - Remotion TIDAK dipakai: butuh download browser sendiri, CDN-nya timeout
    di VM ini (masalah yang sama dengan download Playwright Chromium) —
    fallback ffmpeg yang disahkan instruksi dipakai.
  - Playwright video capture TIDAK menghasilkan file di VM ini (screencast
    tidak menulis apa pun — dibuktikan probe minimal) → Xvfb + x11grab.
  - Edge TTS TIDAK bisa: MITM egress proxy merusak handshake WebSocket
    (respons 101 tanpa header `Connection` yang valid) → gTTS (HTTPS biasa)
    sebagai voiceover.
  - drawtext `:` di teks ("EVAL: 10/10") harus di-escape (`\:`) — ffmpeg
    exit 234 bila tidak.

## 9. GitHub — STATUS: BELUM CAIR (butuh aksi user)

**Repo belum dibuat.** Info dari koordinator (builder Analytics sudah
membuktikan): pembuatan repo via GitHub connector **DITOLAK 403
"Resource not accessible by integration"** — token GitHub App (meta-muse-ai)
tidak punya hak membuat repo di akun personal roxy4798. Jangan buang waktu
retry `create_repository`.

**Yang sudah disiapkan:** kode lengkap secara lokal + `git init` + commit
awal di workspace ini (lihat `git log`). `.gitignore` menutupi
`node_modules/`, `dist/`, `.env`, `test-results/`, `video/work/`.

**Yang harus dilakukan user (sekali):**
1. Buat repo publik **kosong** bernama `solana-token-due-diligence-agent`
   di https://github.com/new (owner roxy4798, Public, tanpa README/.gitignore).
2. Tambahkan repo itu ke instalasi GitHub App:
   https://github.com/apps/meta-muse-ai/installations/new (pilih repo tersebut).
3. Beri tahu Muse — setelah itu kode bisa di-push dari commit lokal ini.
4. **Screenshot PNG harus di-upload via web UI GitHub setelah repo ada** —
   `push_files` menolak konten non-UTF-8 (PNG). File: `screenshots/*.png`
   (dan `video/demo.mp4` bila ingin di-host di repo; bila tidak, video bisa
   di-unggah sebagai release asset).

**URL yang direncanakan:** https://github.com/roxy4798/solana-token-due-diligence-agent

## 10. Catatan infra khusus VM ini (untuk koordinator, bukan untuk juri)

- Internet VM lewat egress proxy terautentikasi (`HTTPS_PROXY` env,
  CA `/run/hatch/egress-tls/ca-bundle.pem`). Headless Chromium tidak bisa
  autentikasi proxy → `scripts/local-proxy.mjs` (forward proxy lokal :18080
  yang menyuntikkan auth dari env saat runtime, tidak pernah di-commit).
- Playwright Chromium diunduh manual (CDN Playwright timeout 30 dtk):
  `curl -C -` resume ke `~/.cache/ms-playwright/chromium-1148/`; ffmpeg
  Playwright (1013) disalin ke `ffmpeg-1010/` (versi yang diminta 1.49.1).
  System Chromium (`/opt/meta-chromium/chrome`) tidak bisa jalan (kebijakan
  WebGL domain) — jangan dikejar.
- Port 4173 di 127.0.0.1 dipakai server preview track Analytics (pid lain);
  preview proyek ini di **:4180** di VM ini (`/tmp/run_preview_agents.sh`).
  Default repo tetap 4173 (`npm run preview`); script test memakai env
  `PLAYWRIGHT_BASE_URL` / `PREVIEW_BASE_URL` untuk override ke 4180.
- **Restart service 10 Des ~09:00 WIB menghapus /tmp** (wrapper script
  preview/proxy + Xvfb): dibuat ulang, server di-restart, Xvfb :99
  dihidupkan lagi. Semua file proyek di `~/workspace` aman.
- Sibling track builders berbagi IP VM ini → kuota CoinGecko free tier +
  RPC publik bersama; jalankan investigasi live secara berurutan, bukan
  paralel.

## 11. Cara menjalankan (untuk juri)

```bash
npm ci
npm run build
npm run preview        # → http://127.0.0.1:4173
# atau CLI: node scripts/due-diligence.mjs SOL --out examples/SOL-memo.md
# test: npm test && npm run test:live && npm run test:e2e
# eval: node scripts/eval.mjs
# video: python3 video/build-video.py
```

Opsional (tanpa key tetap jalan penuh): salin `.env.example` ke `.env` dan isi
`COINGECKO_API_KEY` / `OPENAI_API_KEY` / `HELIUS_API_KEY` / `VITE_BIRDEYE_API_KEY` /
`VITE_VYBE_API_KEY` / `VITE_SENTRY_DSN`. **Jangan pernah commit `.env`.**
