import { saveMaintenanceAction } from '@/app/maintenance-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Settings → Maintenance (head office with its tick; saveMaintenanceAction): { on, message, until (ISO with
// offset, or null) }. While on, everyone except head office sees the maintenance page, in the panel and the app.
export const POST = staffRoute('Settings', async ({ req }) => {
  const b = await body(req)
  return unwrap(await saveMaintenanceAction({ on: b.on === true, message: typeof b.message === 'string' ? b.message : '', until: typeof b.until === 'string' && b.until ? b.until : null })) ?? null
})
