import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { readerTap } from '@/modules/hr/employees'
import { bearer, json, limited, readBody } from '../shared'

export const dynamic = 'force-dynamic'

// POST /api/webhooks/hr-reader/tap  Authorization: Bearer <secret>  {"card": "82510704"}
//   -> {"result": "IN" | "OUT" | "DONE" | "TOO_SOON" | "UNKNOWN" | "INACTIVE" | "NOT_APPROVED", "name"?, "time"?}
//   401 with "register": true = the server does not know this secret (removed): sign up again.
export async function POST(req: Request) {
  const { ip, blocked } = await limited(req, 'tap', 120)
  if (blocked) return json(429, { result: 'ERROR', error: 'too many requests' })
  const body = await readBody(req)
  if (!body) return json(400, { result: 'ERROR', error: 'send JSON' })
  try {
    const r = await withSystem((sys) => readerTap(sys, bearer(req), body.card, ip))
    return json(r.status, r.body)
  } catch (e) {
    log.error('hr_reader_tap_failed', { error: String(e) })
    return json(500, { result: 'ERROR' })
  }
}
