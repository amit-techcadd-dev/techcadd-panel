import { withSystem } from '@/lib/db/withTenant'
import { log } from '@/lib/log'
import { registerReader } from '@/modules/hr/employees'
import { json, limited, readBody } from '../shared'

export const dynamic = 'force-dynamic'

// POST /api/webhooks/hr-reader/register  {"name": "Main Gate"}  ->  {"id": "...", "secret": "<64 hex>"}
// The reader keeps the secret in its flash and shows up in HR → Employees → Readers as Pending.
export async function POST(req: Request) {
  const { ip, blocked } = await limited(req, 'register', 5)
  if (blocked) return json(429, { error: 'too many requests' })
  const body = await readBody(req)
  if (!body) return json(400, { error: 'send JSON' })
  try {
    const r = await withSystem((sys) => registerReader(sys, body.name, ip))
    if (r === 'too_many') return json(429, { error: 'too many readers waiting for approval' })
    log.info('hr_reader_registered', { id: r.id, ip })
    return json(200, r)
  } catch (e) {
    log.error('hr_reader_register_failed', { error: String(e) })
    return json(500, { error: 'failed' })
  }
}
