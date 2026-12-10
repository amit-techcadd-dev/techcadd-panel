import { withSystem, withTenant } from '@/lib/db/withTenant'
import { leavesToRecommend } from '@/modules/hr/leaves'
import { myHr } from '@/modules/hr/my'
import { myPendingConfirm, phoneAttendanceState } from '@/modules/hr/face'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → My HR: the employee's own summary, today, the month's calendar and totals, leaves and short leave, as
// the panel's My HR page (app/(panel)/my-hr/page.tsx) reads them. ?month=YYYY-MM: another month (none: this one).
// hr is null without an HR profile (the app says to ask HR). Only one's own rows are ever read.
export const GET = staffRoute('My HR', async ({ ctx: { actor }, url }) => {
  // the leaves of the branch waiting for this person's word (leave chain): the app points them to the panel
  const toRecommend = await withTenant(actor, (tx) => leavesToRecommend(tx)).catch(() => [])
  // today's card tap waiting for the phone's confirmation (15 minutes, inside the branch)
  const pending = await withTenant(actor, (tx) => myPendingConfirm(tx, actor)).catch(() => null)
  const hr = await withTenant(actor, (tx) => myHr(tx, actor, url.searchParams.get('month')))
  // attendance from the phone: card-only people use the card (as the panel's PhoneAttendance decides)
  const phone = hr?.profile.isActive ? await withSystem((sys) => phoneAttendanceState(sys, actor.userId)).catch(() => null) : null
  return plain({ hr, phone, pending, toRecommend: toRecommend.length })
})
