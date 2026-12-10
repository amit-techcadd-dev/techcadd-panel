import { partnerDetailAction, updatePartnerAction } from '@/app/b2b-actions'
import type { PartnerInput } from '@/modules/b2b/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a partner's "Students & payouts" (partnerDetailAction): their registered students with fees and
// commission, income month by month, payouts, and their figures.
export const GET = staffRoute<{ id: string }>('B2B Partners', async ({ params }) => {
  return plain(unwrap(await partnerDetailAction(params.id)) ?? null)
})

// Staff app → Edit a partner (updatePartnerAction): the fields of POST /b2b/partners, and isActive (switch them off / on).
export const PATCH = staffRoute<{ id: string }>('B2B Partners', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await updatePartnerAction(params.id, b as PartnerInput & { isActive?: boolean }))
  return null
})
