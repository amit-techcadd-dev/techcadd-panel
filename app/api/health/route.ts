import { pool } from '@/lib/db/client'

export const dynamic = 'force-dynamic'

// Used by Coolify / Docker health checks. Public on purpose; reveals nothing but up/down.
export async function GET() {
  try {
    await pool.query('select 1')
    return Response.json({ ok: true })
  } catch {
    return Response.json({ ok: false }, { status: 503 })
  }
}
