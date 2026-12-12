// Loader for scripts/role-audit/audit.ts: runs panel pages' server code outside Next.
// - next/headers → mock-headers.mjs (the test person's session cookie)
// - a 'use client' file → a stub: its components are not run on the server (as Next does)
import { registerHooks, createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const MOCK = new URL('./mock-headers.mjs', import.meta.url).href
const STUB = new URL('./next-stub.mjs', import.meta.url).href
const NAV = createRequire(import.meta.url).resolve('next/dist/client/components/navigation.react-server.js')
const names = (src) => {
  const out = new Set()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) out.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const p of m[1].split(',')) { const n = p.trim().split(/\s+as\s+/).pop()?.trim(); if (n && n !== 'default' && !n.startsWith('type ')) out.add(n) }
  return [...out]
}
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'next/headers' || spec === 'next/headers.js') return { url: MOCK, shortCircuit: true, format: 'module' }
    if (spec === 'next/navigation' || spec === 'next/navigation.js') return { url: new URL('file:///' + NAV.replace(/\\/g, '/')).href, shortCircuit: true, format: 'commonjs' }
    // browser-side pieces of Next: nothing to run on the server here
    if (/^next\/(dynamic|link|image|script)(\.js)?$/.test(spec)) return { url: STUB, shortCircuit: true, format: 'module' }
    return next(spec, ctx)
  },
  load(url, ctx, next) {
    if (url.startsWith('file:') && /\.(tsx?|jsx?)$/.test(url) && !url.includes('node_modules')) {
      let src = ''
      try { src = readFileSync(fileURLToPath(url), 'utf8') } catch { return next(url, ctx) }
      if (/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*\s*['"]use client['"]/.test(src)) {
        const stub = `const C = () => null;\n${names(src).map((n) => `export const ${n} = C;`).join('\n')}\n${/export\s+default/.test(src) ? 'export default C;' : ''}`
        return { format: 'module', source: stub, shortCircuit: true }
      }
    }
    return next(url, ctx)
  },
})

// tsx compiles TypeScript loaded with require() through Module._extensions, past the hooks above: stub there too
import Module from 'node:module'
const USE_CLIENT = /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*\s*['"]use client['"]/
for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
  const orig = Module._extensions[ext]
  if (!orig) continue
  Module._extensions[ext] = function (mod, filename) {
    if (!filename.includes('node_modules')) {
      let src = ''
      try { src = readFileSync(filename, 'utf8') } catch { /* fall through */ }
      if (USE_CLIENT.test(src)) {
        const ns = names(src)
        return mod._compile(`const C = () => null; module.exports = { __esModule: true, default: C${ns.map((n) => `, ${n}: C`).join('')} };`, filename)
      }
    }
    return orig.call(this, mod, filename)
  }
}

// require(): the same swaps as the resolve hook (next/headers → the mock, next/navigation → its server build)
const req = createRequire(import.meta.url)
const SWAP = {
  'next/headers': fileURLToPath(MOCK.replace(/\.mjs$/, '.cjs')),
  'next/navigation': req.resolve('next/dist/client/components/navigation.react-server.js'),
}
const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, parent, ...rest) {
  if (SWAP[request]) return SWAP[request]
  if (/^next\/(dynamic|link|image|script)$/.test(request)) return fileURLToPath(STUB.replace(/\.mjs$/, '.cjs'))
  return origResolve.call(this, request, parent, ...rest)
}
