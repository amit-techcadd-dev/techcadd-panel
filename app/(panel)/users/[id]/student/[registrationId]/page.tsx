export const dynamic = 'force-dynamic'
import { notFound, redirect } from 'next/navigation'
import { StudentProgressPanel } from '@/components/staff-profile'
import { requirePage } from '@/lib/panel/base'
import { studentProgress } from '@/modules/users/profile'

// One student, opened from a trainer's page: attendance day by day, syllabus, tests, ratings, help, status history.
export default async function Page({ params }: { params: Promise<{ id: string; registrationId: string }> }) {
  const { actor, ok } = await requirePage('Users & Staff')
  if (!ok('staff', 'report')) redirect('/users')
  const { id, registrationId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(registrationId)) notFound()
  const d = await studentProgress(actor, registrationId)
  if (!d) notFound()
  return <StudentProgressPanel d={d} backTo={`/users/${id}`} />
}
