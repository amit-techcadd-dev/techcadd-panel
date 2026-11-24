import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { readerPing } from '@/modules/hr/employees'
import { bearer, json, limited } from '../shared'

export const dynamic = 'force-dynamic'

// POST /api/webhooks/hr-reader/ping  Authorization: Bearer <secret>  ->  {"result": "APPROVED" | "NOT_APPROVED"}
// The reader's heartbeat ("last seen" on the Readers tab). 401 with "register": true = sign up again.
export async function POST(req: Request) {
  const { ip, blocked } = await limited(req, 'ping', 30)
  if (blocked) return json(429, { result: 'ERROR', error: 'too many requests' })
  try {
    const r = await withSystem((sys) => readerPing(sys, bearer(req), ip))
    return json(r.status, r.body)
  } catch (e) {
    log.error('hr_reader_ping_failed', { error: String(e) })
    return json(500, { result: 'ERROR' })
  }
}
