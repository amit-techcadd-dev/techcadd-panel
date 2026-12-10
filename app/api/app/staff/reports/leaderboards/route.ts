import { todayIST } from '@/lib/ist'
import { leaderboards } from '@/modules/reports/leaderboards'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i

// Staff app → Leaderboards (as app/(panel)/leaderboards): counselors by conversion, trainers by index and students by
// score over a period (?from=&to=, this month unless another is picked; ?batch= for the students of one batch). Each
// board only for those whose ticks open it, as in the panel.
export const GET = staffRoute('Leaderboards', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const today = todayIST()
  const sp = url.searchParams
  const f = sp.get('from'), t = sp.get('to'), b = sp.get('batch')
  const from = f && ISO.test(f) && f <= today ? f : today.slice(0, 8) + '01'
  const to = t && ISO.test(t) && t >= from && t <= today ? t : today
  const batch = b && UUID.test(b) ? b : null
  const show = { admissions: ok('read', 'report') || ok('read', 'enquiry') || ok('read', 'lead'), teaching: ok('read', 'report') || ok('read', 'teaching') || ok('read', 'batch') }
  const data = await leaderboards(actor, { from, to }, show, batch)
  const top = <T,>(xs: T[] | null) => (xs ? xs.slice(0, 50) : null)
  return plain({ from, to, today, batch, me: actor.userId, showBranch: isSuper && !actor.branchId, admissions: top(data.admissions), trainers: top(data.trainers), students: top(data.students), batches: data.batches })
})
