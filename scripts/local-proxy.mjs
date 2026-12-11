// Local authenticating forward proxy for headless Chromium in this VM.
// Problem: the VM egress proxy (hatch-egress-proxy:3128) needs Basic auth.
// Chromium's --proxy-server rejects embedded credentials
// (ERR_NO_SUPPORTED_PROXIES) and headless Chromium cannot answer a 407
// challenge, so CONNECT fails (ERR_TUNNEL_CONNECTION_FAILED). Node/curl
// work because they send Proxy-Authorization preemptively.
// Fix: this tiny proxy listens on 127.0.0.1:18080 (no auth), injects the
// Proxy-Authorization header from the HTTPS_PROXY env var at runtime, and
// forwards to the egress proxy. Credentials are NEVER written to a file.
// Usage: node scripts/local-proxy.mjs   (then launch Chromium with
// --proxy-server=http://127.0.0.1:18080 --proxy-bypass-list="localhost;127.0.0.1")
import http from 'node:http'
import net from 'node:net'

const LISTEN_PORT = Number(process.env.LOCAL_PROXY_PORT || 18080)
const raw = process.env.HTTPS_PROXY || process.env.https_proxy || ''
if (!raw) {
  console.error('No HTTPS_PROXY env var — nothing to forward to.')
  process.exit(1)
}
const u = new URL(raw)
const EGRESS_HOST = u.hostname
const EGRESS_PORT = Number(u.port || 3128)
const AUTH =
  'Basic ' +
  Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString(
    'base64',
  )

const server = http.createServer()
server.on('connect', (req, clientSocket, head) => {
  const [host, port] = req.url.split(':')
  const upstream = net.connect(EGRESS_PORT, EGRESS_HOST, () => {
    upstream.write(
      `CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\nProxy-Authorization: ${AUTH}\r\nProxy-Connection: keep-alive\r\n\r\n`,
    )
  })
  let established = false
  let buf = Buffer.alloc(0)
  upstream.on('data', (chunk) => {
    if (established) return
    buf = Buffer.concat([buf, chunk])
    const end = buf.indexOf('\r\n\r\n')
    if (end === -1) return
    const statusLine = buf.subarray(0, buf.indexOf('\r\n')).toString()
    const code = Number(statusLine.split(' ')[1])
    console.error(`CONNECT ${req.url} -> egress ${code} (statusLine: ${statusLine})`)
    if (code !== 200) {
      console.error(`CONNECT ${req.url} -> egress ${code}`)
      clientSocket.end(`HTTP/1.1 ${code} Proxy Error\r\n\r\n`)
      upstream.destroy()
      return
    }
    established = true
    if (buf.length > end + 4)
      console.error(
        `CONNECT ${req.url}: rest-bytes=${buf.length - end - 4} (pipelined tunnel data)`,
      )
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    const rest = buf.subarray(end + 4)
    if (rest.length) upstream.write(rest)
    if (head.length) upstream.write(head)
    upstream.pipe(clientSocket)
    clientSocket.pipe(upstream)
  })
  upstream.on('error', (e) => {
    console.error(`upstream error ${req.url}: ${e.message}`)
    if (!established) clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  clientSocket.on('error', () => upstream.destroy())
})
// Plain HTTP requests (Chromium component checks etc.): not needed —
// everything the app uses is HTTPS (CONNECT). Answer empty so a stray
// plain-HTTP request can never crash the proxy (an earlier http.request
// forwarder threw ERR_INVALID_ARG_VALUE on absolute-form paths).
server.on('request', (_req, res) => {
  try {
    res.writeHead(404)
    res.end()
  } catch {
    // ignore
  }
})
server.listen(LISTEN_PORT, '127.0.0.1', () => {
  console.log(`local forward proxy on 127.0.0.1:${LISTEN_PORT} -> ${EGRESS_HOST}:${EGRESS_PORT}`)
})
