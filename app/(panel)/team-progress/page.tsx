export const dynamic = 'force-dynamic'
import { TeamProgressPanel } from '@/components/team-progress-panel'
import { requirePage } from '@/lib/panel/base'
import { teamProgress } from '@/modules/reports/team-progress'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

// Team progress: counselors and telecallers ranked on their leads in a period. ?from=&to=&role=counselor|telecaller|rm_team&user=
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; role?: string; user?: string }> }) {
  const { actor } = await requirePage('Team Progress')
  const sp = await searchParams
  const t = today()
  const from = sp.from && ISO.test(sp.from) ? sp.from : `${t.slice(0, 8)}01`
  const to = sp.to && ISO.test(sp.to) && sp.to >= from ? sp.to : t
  const role = sp.role === 'counselor' || sp.role === 'telecaller' || sp.role === 'rm_team' ? sp.role : 'all'
  const everyone = await teamProgress(actor, { from, to, role })
  const user = sp.user && everyone.some((r) => r.userId === sp.user) ? sp.user : ''
  return <TeamProgressPanel rows={user ? everyone.filter((r) => r.userId === user) : everyone} people={everyone.map((r) => ({ id: r.userId, name: r.name }))} from={from} to={to} role={role} user={user} />
}
