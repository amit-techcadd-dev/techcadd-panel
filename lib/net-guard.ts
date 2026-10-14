import { lookup } from 'dns/promises'
import { isIP } from 'net'

// Addresses the panel's own outgoing connections (branch mail servers, webhooks) must never reach: the server itself,
// the private network its containers sit on (database, Redis) and the cloud metadata address. Settings saved in the
// panel could otherwise be used to probe them.

/** Loopback, private, link-local, carrier-grade NAT, unspecified and multicast addresses (IPv4 and IPv6). */
export function isInternalIp(raw: string): boolean {
  let ip = raw.toLowerCase()
  if (ip.startsWith('::ffff:') && ip.includes('.')) ip = ip.slice(7)
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
  }
  if (isIP(ip) === 6) return ip === '::' || ip === '::1' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || ip.startsWith('ff')
  return true
}

/**
 * Throws unless every address `host` resolves to is a public one. Single-label names ("postgres", "redis") are the
 * names of containers on the server's own network, so they are refused without a lookup.
 */
export async function assertPublicHost(host: string): Promise<void> {
  const h = host.trim().replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (!h || (!isIP(h) && !h.includes('.')) || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) {
    throw new Error('Use the public address of the server (e.g. smtp.gmail.com); internal addresses are not allowed')
  }
  const addrs = isIP(h) ? [h] : await lookup(h, { all: true, verbatim: true }).then((r) => r.map((a) => a.address)).catch(() => {
    throw new Error(`The server ${h} could not be found: check the address`)
  })
  if (!addrs.length || addrs.some(isInternalIp)) throw new Error('Use the public address of the server; internal addresses are not allowed')
}
