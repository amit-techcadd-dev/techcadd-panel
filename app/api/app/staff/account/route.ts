import { clientIpFrom } from '@/lib/client-ip'
import { withSystem } from '@/lib/db/withTenant'
import { loadProfile, updateOwnProfile } from '@/modules/auth/account'
import { myEmployeeDetails } from '@/modules/hr/my-details'
import { AppError, body } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My account (the panel's /account): their profile, two-step sign-in, and their own employee details.
// PATCH { name, phone }: they change their own name and phone (the e-mail is their sign-in; the administrator keeps it).
export const GET = staffRoute(null, async ({ ctx }) => {
  const profile = await loadProfile(ctx.session.userId)
  if (!profile) throw new AppError(401, 'Your sign-in has ended. Sign in again.', 'unauthorized')
  const employee = await withSystem((sys) => myEmployeeDetails(sys, ctx.session.userId)).catch(() => null)
  const branch = ctx.isSuper ? 'Head office (all branches)' : ctx.branches.map((b) => `${b.code} — ${b.name}`).join(', ') || null
  return { profile, employee, branch }
})

export const PATCH = staffRoute(null, async ({ req, ctx }) => {
  const b = await body(req)
  const r = await updateOwnProfile(ctx.session.userId, { name: String(b.name ?? ''), phone: String(b.phone ?? '') }, clientIpFrom(req.headers) ?? undefined)
  if (!r.ok) throw new AppError(400, r.error)
  return { name: r.name }
})
