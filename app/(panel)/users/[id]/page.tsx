export const dynamic = 'force-dynamic'
import { notFound, redirect } from 'next/navigation'
import { StaffProfilePanel } from '@/components/staff-profile'
import { requirePage } from '@/lib/panel/base'
import { staffProfile, todayPeriod } from '@/modules/users/profile'
import { staffWork } from '@/modules/users/staff-work'
import { StaffWorkParts } from '@/components/staff-work'

const ISO = /^\d{4}-\d{2}-\d{2}$/

// A staff member's page (Users & Staff → their name): what they did in a period (this month by default), by their roles,
// and the HR side in one place - attendance, leaves, tasks, weekly reports - each with the viewer's own tick.
// Only "See staff performance". ?from=&to=&tab=
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { actor, ok } = await requirePage('Users & Staff')
  if (!ok('staff', 'report')) redirect('/users')
  const { id } = await params
  const sp = await searchParams
  const def = todayPeriod()
  const from = sp.from && ISO.test(sp.from) ? sp.from : def.from
  const to = sp.to && ISO.test(sp.to) && sp.to >= from ? sp.to : def.to
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const p = await staffProfile(actor, id, { from, to })
  if (!p) notFound()
  const w = await staffWork(actor, id, { from, to }).catch(() => null)
  return <StaffProfilePanel p={p} from={from} to={to} work={w ? <StaffWorkParts w={w} userId={id} name={p.user.name} from={from} to={to} canExport={ok('export', 'staff')} /> : null} />
}
