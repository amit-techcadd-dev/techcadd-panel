export const dynamic = 'force-dynamic'
import { HrFacesPanel } from '@/components/hr-faces'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { faceList } from '@/modules/hr/face'

// Face enrolment: every employee and whether their face is saved (head office: all branches, or the one picked).
// Saving a face needs an approved branch tablet: there the "Enrol face" buttons show (or the tablet's own Face save).
export default async function Page({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { actor, isSuper, branches } = await requirePage('Face Enrolment')
  const sp = await searchParams
  const people = await withTenant(actor, (tx) => faceList(tx, actor, { branchId: isSuper ? sp.branch ?? null : null }))
  return <HrFacesPanel people={people} isSuper={isSuper} branch={isSuper ? sp.branch ?? '' : ''} branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []} />
}
