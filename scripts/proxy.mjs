// Chromium launch args for headless Playwright in this VM.
// The VM egress proxy needs Basic auth, which headless Chromium cannot do
// (embedded creds -> ERR_NO_SUPPORTED_PROXIES; 407 challenge -> tunnel
// failure). scripts/local-proxy.mjs runs a local no-auth forward proxy on
// 127.0.0.1:18080 that injects the auth from the HTTPS_PROXY env var at
// runtime (never committed). Chromium points at it, bypasses it for local
// preview/dev servers, and ignores the egress proxy's MITM CA (test-only).
// Start the proxy first:  node scripts/local-proxy.mjs
//
// --disable-web-security is TEST-ONLY: the egress proxy's MITM layer
// intermittently breaks CORS preflights (OPTIONS) to api.coingecko.com —
// the same call succeeds or fails run-to-run, and curl preflights prove
// CoinGecko's CORS is correctly configured. The shipped app makes standard
// CORS requests that work in a normal browser; the flag only lets this
// VM's test browser reach the live APIs. Never ship it in the app.
export function chromiumProxyArgs() {
  return [
    '--proxy-server=http://127.0.0.1:18080',
    '--proxy-bypass-list=localhost;127.0.0.1;::1',
    '--ignore-certificate-errors',
    '--disable-web-security',
  ]
}
