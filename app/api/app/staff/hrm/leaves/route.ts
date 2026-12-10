import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { leaveYearOf } from '@/modules/hr/days'
import { groupMemberIds, groupOptions } from '@/modules/hr/groups'
import { listLeaves, whoIsOff, type LeaveStatus } from '@/modules/hr/leaves'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const STATUSES = ['pending', 'approved', 'rejected', 'cancelled']

// Staff app → Leaves (as app/(panel)/hr/leaves): the applications waiting for a decision (any year) and those of the
// leave year (April to March, ?status= to filter), who is off this month (?month=YYYY-MM), and ?group= (a team).
export const GET = staffRoute('Leaves', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const today = todayIST()
  const sp = url.searchParams
  const year = leaveYearOf(today)
  const m = sp.get('month') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7)
  const s = sp.get('status') ?? ''
  const status = STATUSES.includes(s) ? (s as LeaveStatus) : ''
  const group = sp.get('group') || undefined
  const d = await withTenant(actor, async (tx) => ({
    leaves: [...(await listLeaves(tx, actor, { status: 'pending' })), ...(await listLeaves(tx, actor, { year, status: status || undefined })).filter((l) => l.status !== 'pending' || status === 'pending')]
      .filter((l, i, a) => a.findIndex((x) => x.id === l.id) === i),
    off: await whoIsOff(tx, actor, month),
    groups: await groupOptions(tx, actor),
    only: await groupMemberIds(tx, group),
  }))
  const keep = (u: string) => !d.only || d.only.has(u)
  return plain({
    year, month, status, today, group: group ?? '', groups: d.groups, me: actor.userId, isSuper,
    leaves: d.leaves.filter((l) => keep(l.userId)).slice(0, 300),
    off: d.off.map((o) => ({ ...o, people: o.people.filter((p) => keep(p.userId)) })).filter((o) => o.people.length),
    can: { approve: ok('approve', 'staff') },
  })
})
