export const dynamic = 'force-dynamic'
import { CalendarPanel } from '@/components/calendar-panel'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/modules/fees/plan'
import { calendar } from '@/modules/reports/calendar'

// The work calendar: a month of calls, leads, visits, follow-ups, registrations and payments, and one day in full
// (today unless another day is picked). Month and day live in the address (?month=2026-10&day=2026-10-10).
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; day?: string }> }) {
  const { actor, isSuper, user } = await requirePage('Calendar')
  const sp = await searchParams
  const today = todayIST()
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : today
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : day.slice(0, 7)
  const data = await withTenant(actor, (tx) => calendar(tx, actor, { month, day: day.startsWith(month) ? day : `${month}-01`, today, branchId: actor.branchId }))
  return <CalendarPanel data={data} scope={isSuper ? user.branchName : ''} />
}
