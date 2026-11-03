export const dynamic = 'force-dynamic'
import { sql } from 'drizzle-orm'
import { notFound } from 'next/navigation'
import { CollegePage } from '@/components/campus-college-page'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { collegeDetail } from '@/modules/campus/service'

export const metadata = { title: 'College | Campus Connect' }

// One college and everything about it. Opened by Approve or View on Campus Connect's Requests, and from Colleges and Bookings.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mail?: string }> }) {
  const { actor, ok } = await requirePage('Campus Connect')
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const d = await collegeDetail(actor, id)
  if (!d) notFound()
  const [staff, branches] = await Promise.all([
    withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string }>(sql`select u.id, u.name from users u where u.is_active and u.deleted_at is null and not exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and ro.kind in ('student', 'partner')) order by lower(u.name) limit 2000`)).rows),
    withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string }>(sql`select id, name from branch_options()`)).rows),
  ])
  return (
    <CollegePage staff={staff} branches={branches} mail={sp.mail ?? ''} leadsOpen={ok('read', 'collegelead')}
      d={{ ...d, college: { ...d.college, createdAt: new Date(d.college.createdAt).toISOString(), updatedAt: new Date(d.college.updatedAt).toISOString() } }}
      can={{ staff: ok('staff', 'campus'), approve: ok('approve', 'campus'), assign: ok('assign', 'campus'), complete: ok('complete', 'campus'), update: ok('update', 'campus'), create: ok('create', 'campus'), plan: ok('plan', 'campus'), export: ok('export', 'campus'), event: ok('create', 'event'), eventOpen: ok('read', 'event'), del: ok('delete', 'campus') }} />
  )
}
