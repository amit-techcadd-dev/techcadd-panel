import { setRoleLeadSourcesAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Roles & Permissions → Leads & enquiries → Which leads this role sees (setRoleLeadSourcesAction):
// { sources: null } every lead of the branch, or { sources: [source id, ...] } only leads from those sources. A lead
// given to the person or added by them is always theirs; the database enforces it.
export const POST = staffRoute<{ key: string }>('Roles & Permissions', async ({ req, params }) => {
  const b = await body(req)
  const sources = Array.isArray(b.sources) ? b.sources.filter((x): x is string => typeof x === 'string') : null
  return unwrap(await setRoleLeadSourcesAction(params.key, sources)) ?? null
})
