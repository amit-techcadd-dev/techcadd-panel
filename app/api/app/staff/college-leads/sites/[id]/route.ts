import { saveCollegeSiteAction } from '@/app/campus-actions'
import type { SiteInput } from '@/modules/college-leads/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → College Leads → change a college site (the pencil beside it): as POST /college-leads/sites, for this college.
export const PATCH = staffRoute<{ id: string }>('College Leads', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await saveCollegeSiteAction(params.id, b as SiteInput)) ?? null
})
