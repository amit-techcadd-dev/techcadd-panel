import { readFileSync } from 'node:fs'

// The baseline policy for every response. Pages also get a stricter one per request from proxy.ts (scripts only with
// that request's nonce); a browser enforces both, so on pages an inline script without the nonce is refused. This one
// stays for what proxy.ts does not see. Dev mode (React refresh) additionally needs 'unsafe-eval' and a websocket.
// 'wasm-unsafe-eval' lets the photo check on the registration page run its face detector (WebAssembly, this origin).
const dev = process.env.NODE_ENV !== 'production'
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

// The id of this Docker build (the Dockerfile writes it; none in dev). With it, a page left open while a new version is
// deployed reloads itself on its next click, instead of "This page couldn't load" (its old Server Actions are gone).
const deploymentId = (() => { try { return readFileSync('.deployment-id', 'utf8').trim() || undefined } catch { return undefined } })()

/** @type {import('next').NextConfig} */
const nextConfig = {
  deploymentId,
  // Type errors now fail the build (they used to be ignored). NEXT_DIST_DIR lets a build run beside a live dev server.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  images: {
    unoptimized: true,
  },
  poweredByHeader: false,
  // Lighter builds on the shared server (see the Dockerfile): 1 build worker instead of one per core (each worker is its own
  // Node process with its own memory: 2 of them pushed the server, already deep in swap, over the edge and the other
  // sites stalled), and no source maps (the server logs never used them). Slower to build, nothing else slows down.
  experimental: { cpus: 1, serverSourceMaps: false },
  enablePrerenderSourceMaps: false,
  // `next dev` refuses its scripts to any host but localhost, so a phone or tablet opening http://192.168.x.x:3000
  // got the page with no JavaScript (menu, pop-ups and buttons dead). Allow the private LAN ranges; dev only.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`), '*.local'],
  // The QR code / link on a certificate of the OLD techcadd system: certificate.php?reg=TCD/4009/472&code=4009.
  // The query string is carried over; /verify/legacy finds the old certificate (or its new one).
  async redirects() {
    return [{ source: '/certificate.php', destination: '/verify/legacy', permanent: true }]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self)' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Content-Security-Policy', value: CSP },
        ],
      },
      {
        // Uploaded files: later rules win, so this replaces the page CSP. Sandboxed, nothing else may load.
        source: '/documents/:path*',
        headers: [{ key: 'Content-Security-Policy', value: "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }],
      },
    ]
  },
}

export default nextConfig
