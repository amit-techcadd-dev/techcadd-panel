import 'server-only'
// Maintenance mode, read where every request passes (proxy.ts) and by the panel frame. Kept 5 seconds per server
// process, so switching it on or off reaches every process within seconds without a database trip per request.
import { sql } from 'drizzle-orm'
import { withSystem } from '@/lib/db/withTenant'
import { DEFAULTS, type MaintenanceConfig } from '@/lib/config/store'
import { log } from '@/lib/log'

let memo: { at: number; value: MaintenanceConfig } | null = null

/** The maintenance setting now. On a database error the last known value is kept (or "off" when there is none). */
export async function maintenance(): Promise<MaintenanceConfig> {
  if (memo && Date.now() - memo.at < 5000) return memo.value
  try {
    const [row] = (await withSystem((tx) => tx.execute<{ config: Partial<MaintenanceConfig> }>(sql`select config from app_config where key = 'maintenance'`))).rows
    memo = { at: Date.now(), value: { ...DEFAULTS.maintenance, ...(row?.config ?? {}) } }
  } catch (e) {
    log.warn('maintenance_read_failed', { error: e instanceof Error ? e.message : String(e) })
    if (!memo) return DEFAULTS.maintenance
  }
  return memo!.value
}
/** After saving: this process sees the change at once. */
export const forgetMaintenance = () => { memo = null }

/** What still works during maintenance for everyone: certificate / receipt checks, signing in (head office), this page. */
export const OPEN_IN_MAINTENANCE = (path: string) =>
  path === '/verify' || path.startsWith('/verify/') || path === '/maintenance' || path === '/login' || path.startsWith('/login/') || path === '/api/logout' || path === '/api/health'
