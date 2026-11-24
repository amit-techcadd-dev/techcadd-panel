export const dynamic = 'force-dynamic'
import { HrFacesPanel } from '@/components/hr-faces'
import { withTenant } from '@/lib/db/withTenant'
import { requirePage } from '@/lib/panel/base'
import { facePeople } from '@/modules/hr/face'

// Face enrolment: HR, signed in on an approved branch tablet, enrols employees' faces (the tablet gate is in the page).
export default async function Page() {
  const { actor } = await requirePage('Face Enrolment')
  if (!actor.branchId) return <section className="page-container col-page"><div className="page-heading"><div><p className="eyebrow">HR / Face enrolment</p><h1>Face enrolment</h1><p className="subheading">Pick a branch first.</p></div></div></section>
  const people = await withTenant(actor, (tx) => facePeople(tx, actor))
  return <HrFacesPanel people={people} />
}
