export const dynamic = 'force-dynamic'
import { notFound, redirect } from 'next/navigation'
import { StaffProfilePanel } from '@/components/staff-profile'
import { requirePage } from '@/lib/panel/base'
import { staffProfile, todayPeriod } from '@/modules/users/profile'

const ISO = /^\d{4}-\d{2}-\d{2}$/

// A staff member's page (Users & Staff → their name): what they did in a period (this month by default), by their roles.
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
  return <StaffProfilePanel p={p} from={from} to={to} />
}
