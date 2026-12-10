import { deleteWebLeadAction, editWebLeadAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const s = (v: unknown) => (typeof v === 'string' ? v : null)

// Staff app: correct a website form as it arrived (the panel's Edit): { name, phone?, email?, course?, location? }.
// The panel's own action checks the tick; a form that gets a valid number may become a lead by itself.
export const PATCH = staffRoute<{ id: string }>('Web Leads', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await editWebLeadAction({ id: params.id, name: s(b.name) ?? '', phone: s(b.phone), email: s(b.email), course: s(b.course), location: s(b.location) }))
})

// Delete spam or a duplicate (the panel's Delete; one that is already a lead is refused by the action).
export const DELETE = staffRoute<{ id: string }>('Web Leads', async ({ params }) => unwrap(await deleteWebLeadAction(params.id)))
