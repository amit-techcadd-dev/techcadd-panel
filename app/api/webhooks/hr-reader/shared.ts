// The ESP32 card readers' API (no login): a reader signs up once (Pending), keeps its secret, and sends taps with it.
// Staff approve it in HR → Employees → Readers. Every call runs as the system and is rate limited per address.
import { clientIpFrom } from '@/lib/client-ip'
import { underLimit } from '@/lib/redis'

export const MAX_BODY = 2_000

export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return null
  const raw = await req.text()
  if (raw.length > MAX_BODY) return null
  if (!raw.trim()) return {}
  try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null } catch { return null }
}

export const bearer = (req: Request) => (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim().toLowerCase() || null

/** Per address: plenty for a busy entrance (a tap every second), far too few to guess a secret. */
export async function limited(req: Request, kind: string, perMinute: number) {
  const ip = clientIpFrom(req.headers) ?? 'unknown'
  return { ip, blocked: !(await underLimit(`hrreader:${kind}:${ip}`, perMinute, 60)) }
}

export const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
