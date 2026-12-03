export const dynamic = 'force-dynamic'
import { redirect } from 'next/navigation'
import { sql } from 'drizzle-orm'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { certificatePage } from '@/modules/certificates/service'
import { summaries } from '@/modules/reports/service'

// Students: the list only (details, fees, documents, portal login, attendance calendar). Batches and who is in them are on
// the Batches page (old links with ?tab=batches go there).
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { actor, ok } = await requirePage('Students')
  const sp = await searchParams
  if (sp.tab === 'batches' || !ok('read', 'certificate')) redirect('/batches')
  const d = await withTenant(actor, async (tx) => ({
    catalogs: await cachedCatalogs(tx),
    certs: await certificatePage(tx, actor, { limit: 25 }),
    sums: await summaries(tx, actor),
    // the trainers of the batches this person sees (the Trainer filter)
    trainers: (await tx.execute<{ id: string; name: string }>(sql`select distinct u.id, u.name from batches b join users u on u.id = b.trainer_id
      where b.is_active and b.deleted_at is null order by u.name`)).rows,
  }))
  return <Screen name="students" props={{
    list: {
      rows: d.certs.rows, total: d.certs.total, summary: d.sums.students, departments: d.catalogs.departments, trainers: d.trainers,
      canCreateLogin: ok('create', 'user'), canResetLogin: ok('password', 'user'), canToggleLogin: ok('status', 'user'), canSeeAttendance: ok('read', 'attendance'), canComplete: ok('complete', 'registration'), canStatus: ok('status', 'registration'), canReactivate: ok('approve', 'registration'),
    },
  }} />
}
