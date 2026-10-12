import { timingSafeEqual } from 'crypto'
import { clientIpFrom } from '@/lib/client-ip'
import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { underLimit } from '@/lib/redis'
import { ingestWebLead } from '@/modules/web-leads/service'

export const dynamic = 'force-dynamic'

// Website forms post their leads here, from the website's SERVER (the secret must never be in the browser):
//   POST /api/webhooks/web-leads   Authorization: Bearer $WEBLEADS_SECRET   Content-Type: application/json
//   { "site": "https://techcaddludhiana.com", "sourceUrl": "<page of the form>", "externalId": "<the site's own id>",
//     "name": "...", "phone": "...", "email": "...", "course": "...", "location": "...", "message": "...", "submittedAt": "..." }
// Several at once: send an array (at most 500). Sending the same lead again (same site + externalId) adds nothing.
const MAX = 500
const MAX_BYTES = 2_000_000 // 500 ordinary form leads fit easily

function authorized(req: Request) {
  const secret = process.env.WEBLEADS_SECRET
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(given), b = Buffer.from(secret ?? '')
  return !!secret && secret.length >= 24 && a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const ip = clientIpFrom(req.headers) ?? 'unknown'
  if (!(await underLimit(`weblead:${ip}`, 600, 60))) return Response.json({ error: 'too many requests' }, { status: 429 })
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return Response.json({ error: 'too large: send fewer leads at once' }, { status: 413 })
  const raw = await req.text()
  if (raw.length > MAX_BYTES) return Response.json({ error: 'too large: send fewer leads at once' }, { status: 413 })
  let body: unknown
  try { body = JSON.parse(raw) } catch { return Response.json({ error: 'send JSON' }, { status: 400 }) }
  const items = Array.isArray(body) ? body : [body]
  if (!items.length || items.length > MAX) return Response.json({ error: `send 1 to ${MAX} leads` }, { status: 400 })

  const results: { status: string; error?: string }[] = []
  for (const item of items) {
    // Each lead on its own: one bad lead does not stop the others.
    try {
      results.push(await withSystem((tx) => ingestWebLead(tx, item as never)))
    } catch (e) {
      const issues = (e as { issues?: { message: string; path: (string | number)[] }[] }).issues
      const error = issues ? issues.map((i) => `${i.path.join('.') || 'lead'}: ${i.message}`).join('; ') : e instanceof Error ? e.message : 'failed'
      if (!issues) log.error('weblead.error', { error: e })
      results.push({ status: 'error', error })
    }
  }
  const count = (s: string) => results.filter((r) => r.status === s).length
  return Response.json({ ok: !count('error'), received: items.length, placed: count('placed') + count('added_to_existing'), waiting: count('waiting'), duplicate: count('duplicate'), errors: count('error'), results: Array.isArray(body) ? results : undefined, result: Array.isArray(body) ? undefined : results[0] })
}
