export const dynamic = 'force-dynamic'
import { redirect } from 'next/navigation'
import { HrKiosk } from '@/components/hr-kiosk'
import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { kioskBranch } from '@/modules/hr/attendance'
import { facePeople } from '@/modules/hr/face'

export const metadata = { title: 'Attendance | techcadd' }

// The attendance kiosk: the shared screen at a branch's entrance, signed in with the branch's kiosk login (a role with
// "Run the kiosk"). Employees type their code or card number (a USB card reader types it too), the camera takes their
// picture and the location is recorded. Two screens: Attendance and Face save (the employee saves their own face,
// typing their own ID). Signed out: the proxy sends people to /login. Everyone else keeps the old
// meaning of this address (students' batches and attendance).
export default async function Page() {
  const { actor, mustChange } = await getActor({ allowMustChange: true })
  if (mustChange) redirect('/')
  if (actor.role === 'super_admin' || !actor.branchId || !can(actor, 'create', 'kiosk')) redirect('/students?tab=batches')
  const [branch, people] = await withTenant(actor, async (tx) => [await kioskBranch(tx, actor), await facePeople(tx, actor)] as const)
  const hr = can(actor, 'update', 'staff')
  // Face save on the tablet: names only (no employee IDs), so the ID the employee types proves it is them
  return <HrKiosk branch={branch ?? 'Branch'} people={people.map((p) => ({ userId: p.userId, name: p.name, designation: p.designation, enrolledAt: p.enrolledAt }))} askCode={!hr} />
}
