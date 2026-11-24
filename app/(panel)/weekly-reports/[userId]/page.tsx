export const dynamic = 'force-dynamic'
import { notFound } from 'next/navigation'
import { PersonWeekPanel } from '@/components/hr-weekly-summary'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { personWeek } from '@/modules/hr/weekly'

// One person's week, all four steps together: the step tracker, the week's facts (attendance, tasks), their report,
// the manager's summary (written here by someone with "Review") and their acknowledgement, with the earlier weeks.
export default async function Page({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<{ week?: string }> }) {
  const { actor } = await requirePage('Weekly Reports')
  const { userId } = await params
  const sp = await searchParams
  const d = await withTenant(actor, (tx) => personWeek(tx, actor, userId, sp.week ?? null)).catch(() => null)
  if (!d) notFound()
  return <PersonWeekPanel d={d} base="/weekly-reports" />
}
