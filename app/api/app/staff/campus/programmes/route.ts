import { saveProgrammeAction } from '@/app/campus-actions'
import type { ProgrammeInput } from '@/modules/campus/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Campus Connect → Catalogue → Add programme (saveProgrammeAction): domain, title, description, outcomes,
// duration, audience, prerequisites, mode (online|offline|both), certificate, isActive.
export const POST = staffRoute('Campus Connect', async ({ req }) => {
  const b = await body(req)
  unwrap(await saveProgrammeAction(null, b as ProgrammeInput))
  return null
})
