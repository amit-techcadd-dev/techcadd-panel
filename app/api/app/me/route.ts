import { clientIpFrom } from '@/lib/client-ip'
import { withTenant } from '@/lib/db/withTenant'
import { loadProfile, updateOwnProfile } from '@/modules/auth/account'
import { AppError, appRoute, body } from '@/modules/portal/app-api'
import { myProfile } from '@/modules/portal/service'

export const dynamic = 'force-dynamic'

// The student: name, sign-in e-mail, phone, photo, what the office still needs (photo / Aadhaar), and a birthday card on the day.
export const GET = appRoute(async ({ ctx }) => {
  const account = await loadProfile(ctx.session.userId)
  if (!account) throw new AppError(401, 'Your sign-in has ended. Sign in again.', 'unauthorized')
  const profile = await withTenant(ctx.actor, (tx) => myProfile(tx, ctx.actor))
  return { ...account, branch: ctx.session.branchName, ...profile }
})

// { name, phone }: the student edits their own name and phone (the e-mail is their sign-in and stays with the office).
export const PATCH = appRoute(async ({ req, ctx }) => {
  const b = await body(req)
  const r = await updateOwnProfile(ctx.session.userId, { name: String(b.name ?? ''), phone: String(b.phone ?? '') }, clientIpFrom(req.headers) ?? undefined)
  if (!r.ok) throw new AppError(400, r.error)
  return { name: r.name }
})
