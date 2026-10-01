export const dynamic = 'force-dynamic'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { listCourses, loadCatalogs } from '@/modules/catalog/service'

export default async function Page() {
  const { actor, ok } = await requirePage('Courses')
  const d = await withTenant(actor, async (tx) => ({ courses: await listCourses(tx), catalogs: await loadCatalogs(tx) }))
  return <Screen name="courses" props={{ rows: d.courses, catalogs: d.catalogs, canCreate: ok('create', 'catalog') }} />
}
