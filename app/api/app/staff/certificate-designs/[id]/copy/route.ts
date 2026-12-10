import { revalidatePath } from 'next/cache'
import { withTenant } from '@/lib/db/withTenant'
import { getDesign, saveDesign } from '@/modules/events/service'
import { AppError, body } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Designs → Save a copy (the canvas's "Save as copy" / "Save a copy for my branch"): the
// design saved again as a new one of the branch being worked in, as the panel's /api/cert-designs saves it (saveDesign:
// certdesign:update; a route there, not a server action, so the same service is called here). { name? } (default
// "<name> (copy)"). Returns the new design's id.
export const POST = staffRoute<{ id: string }>('Certificate Designs', async ({ req, ctx: { actor }, params }) => {
  const b = await body(req).catch(() => ({} as Record<string, unknown>))
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw new AppError(404, 'This design was not found.', 'not_found')
  const id = await withTenant(actor, async (tx) => {
    const d = await getDesign(tx, actor, params.id)
    if (!d) throw new AppError(404, 'This design was not found.', 'not_found')
    const name = (typeof b.name === 'string' && b.name.trim() ? b.name : `${d.name} (copy)`).trim().slice(0, 80)
    return saveDesign(tx, actor, null, { name, design: d.design as never })
  })
  revalidatePath('/certificate-designs')
  return { id }
})
