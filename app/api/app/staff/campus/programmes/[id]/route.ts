import { saveProgrammeAction } from '@/app/campus-actions'
import type { ProgrammeInput } from '@/modules/campus/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Catalogue → Edit a programme (saveProgrammeAction with its id): the fields of POST /campus/programmes.
export const PATCH = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await saveProgrammeAction(params.id, b as ProgrammeInput))
  return null
})
