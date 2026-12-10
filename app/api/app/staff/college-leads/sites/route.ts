import { saveCollegeSiteAction } from '@/app/campus-actions'
import type { SiteInput } from '@/modules/college-leads/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → College Leads → Add site: { name, website, city, branchId } (saveCollegeSiteAction; only head office picks
// the branch). Its waiting leads go to the branch at once. Returns { id, claimed }.
export const POST = staffRoute('College Leads', async ({ req }) => {
  const b = await body(req)
  return unwrap(await saveCollegeSiteAction(null, b as SiteInput)) ?? null
})
