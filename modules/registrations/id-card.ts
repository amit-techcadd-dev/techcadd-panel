import 'server-only'
import { getActor } from '@/lib/auth/current'
import { UUID } from '@/lib/auth/acting'
import { withSystem, withTenant, type Actor } from '@/lib/db/withTenant'
import type { IdCardData } from '@/lib/id-card'
import { requirePage } from '@/lib/panel/base'
import { addMonths } from '@/modules/fees/plan'
import { ownsRegistration } from '@/modules/portal/study'
import { registrationDetails } from '@/modules/registrations/service'

/**
 * The ID card of one registration for the person asking (the card's page and its PDF): a student only their own, staff
 * with Registration. null when not found or not theirs.
 */
export async function openIdCard(id: string): Promise<{ v: IdCardData; photoId: string | null; actor: Actor; student: boolean } | null> {
  const { actor: me } = await getActor()
  const student = me.role === 'student'
  if (!UUID.test(id)) return null
  let r, actor = me
  if (student) {
    // their own registration only (the student rule returns only theirs); then read it as the office would
    if (!(await withTenant(me, (tx) => ownsRegistration(tx, id)))) return null
    const office: Actor = { userId: me.userId, role: 'super_admin', branchId: null }
    r = await withSystem((tx) => registrationDetails(tx, office, id))
  } else {
    actor = (await requirePage('Registration')).actor
    r = await withTenant(actor, (tx) => registrationDetails(tx, actor, id))
  }
  if (!r) return null
  return {
    actor, student, photoId: r.photoId,
    v: {
      name: r.name, course: r.course ?? r.department ?? '—', regNo: r.regNo, enrolledOn: r.enrollmentDate,
      // valid for the course; a year when the finish date is not known
      validUntil: r.expectedEndDate ?? addMonths(r.enrollmentDate, 12),
      campus: r.branchCity || r.branch, photoUrl: r.photoId ? `/documents/${r.photoId}` : null,
    },
  }
}
