import { createUserAction, staffElsewhereAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Branches → Add counselor / accountant: the people of OTHER branches holding ?role= who could also work in
// this one (staffElsewhereAction). This branch's own team comes with the branch (GET /staff/branches/<id>).
export const GET = staffRoute<{ id: string }>('Branches', async ({ params, url }) => {
  const role = url.searchParams.get('role') ?? ''
  if (!role) throw new AppError(400, 'Which role?', 'bad_request')
  return plain(unwrap(await staffElsewhereAction(params.id, role)))
})

// Staff app → Branches → Add team member (the panel's member form: createUserAction with this branch). { name, email,
// phone, roles: [...] } — only roles this person may give. In a branch still being set up the login goes out when it is
// activated; otherwise it is e-mailed now. Returns { email, status: emailed | pending_activation | show, tempPassword }
// (the one-time password only when the mail could not be sent, to hand over in person).
export const POST = staffRoute<{ id: string }>('Branches', async ({ req, params }) => {
  const b = await body(req)
  const roles = Array.isArray(b.roles) ? b.roles.filter((x): x is string => typeof x === 'string') : []
  if (!roles.length) throw new AppError(400, 'Tick at least one role')
  const phone = typeof b.phone === 'string' && b.phone.trim() ? b.phone.trim() : null
  return plain(unwrap(await createUserAction({ name: typeof b.name === 'string' ? b.name : '', email: typeof b.email === 'string' ? b.email : '', phone, roles, branchId: params.id })))
})
