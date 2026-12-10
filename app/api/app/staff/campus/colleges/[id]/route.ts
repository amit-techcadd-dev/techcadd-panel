import { deleteCollegeAction, saveCollegeAction } from '@/app/campus-actions'
import { collegeDetail, type CollegeInput } from '@/modules/campus/service'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { branchOptions, campusCan, plainCollege, staffOptions } from '../../shared'

export const dynamic = 'force-dynamic'

// Staff app → one college (app/(panel)/campus-connect/college/[id]): who it is, its people (approve or turn down their
// logins), its bookings, seminars, placement drives, documents, feedback, messages and latest notices; the staff and
// branches a booking can be given to, and the ticks.
export const GET = staffRoute<{ id: string }>('Campus Connect', async ({ ctx: { actor, ok }, params }) => {
  const d = await collegeDetail(actor, params.id)
  if (!d) throw new AppError(404, 'College not found', 'not_found')
  const [staff, branches] = await Promise.all([staffOptions(actor), branchOptions(actor)])
  return plain({ ...d, college: plainCollege(d.college), staff, branches, leadsOpen: ok('read', 'collegelead'), can: campusCan(ok) })
})

// Staff app → Edit college (saveCollegeAction with its id): the fields of POST /campus/colleges.
export const PATCH = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await saveCollegeAction(params.id, b as CollegeInput & { branchId?: string | null; managerId?: string | null }))
  return null
})

// Staff app → Delete college (deleteCollegeAction: says why when it cannot be deleted).
export const DELETE = staffRoute<{ id: string }>('Campus Connect', async ({ params }) => {
  unwrap(await deleteCollegeAction(params.id))
  return null
})
