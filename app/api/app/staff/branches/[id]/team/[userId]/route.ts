import { branchSetupAction, setStaffAccessAction, setUserRolesAction, shareStaffAction, unshareStaffAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

type P = { id: string; userId: string }

// Staff app → Branches → set someone as the branch's counselor / accountant: { role }. As the panel does it: someone of
// this branch's own team gets the role added (setUserRolesAction); someone of another branch is shared with this one and
// keeps their own branch and login (shareStaffAction). Returns { name, shared }.
export const POST = staffRoute<P>('Branches', async ({ req, params }) => {
  const b = await body(req)
  const role = typeof b.role === 'string' ? b.role : ''
  if (!role) throw new AppError(400, 'Which role?', 'bad_request')
  const setup = unwrap(await branchSetupAction(params.id))!
  const own = setup.team.find((m) => m.id === params.userId && !m.home)
  if (own) {
    unwrap(await setUserRolesAction(own.id, [...own.roles, role]))
    return { name: own.name, shared: false }
  }
  const r = unwrap(await shareStaffAction(params.id, params.userId))
  return plain({ name: (r as { name?: string } | undefined)?.name ?? '', shared: true })
})

// Staff app → Branches → what someone shared from another branch sees here: { access: 'own' | 'full' }
// (setStaffAccessAction: own work only, or everything their role allows in this branch).
export const PATCH = staffRoute<P>('Branches', async ({ req, params }) => {
  const b = await body(req)
  return unwrap(await setStaffAccessAction(params.id, params.userId, b.access === 'full' ? 'full' : 'own')) ?? null
})

// Staff app → Branches → stop someone shared from another branch working here (unshareStaffAction); they keep their own.
export const DELETE = staffRoute<P>('Branches', async ({ params }) => unwrap(await unshareStaffAction(params.id, params.userId)) ?? null)
