export const dynamic = 'force-dynamic'
import { redirect } from 'next/navigation'
import { AccountPanel } from '@/components/account-panel'
import { loadPanelBase } from '@/lib/panel/base'
import { loadProfile } from '@/modules/auth/account'
import { withSystem } from '@/lib/db/withTenant'
import { myEmployeeDetails } from '@/modules/hr/my-details'

// My account: open to everyone signed in to the panel (reached from the profile menu, not the sidebar).
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const b = await loadPanelBase()
  const profile = await loadProfile(b.session.userId)
  if (!profile) redirect('/api/logout')
  const { tab } = await searchParams
  // their own HR profile (employee ID and the rest); the tablet's own login has none and shows nothing
  const employee = b.session.role === 'attendance_kiosk' ? undefined : await withSystem((sys) => myEmployeeDetails(sys, b.session.userId)).catch(() => null)
  return <AccountPanel profile={profile} tab={tab === 'security' ? 'security' : 'profile'} initials={b.user.initials} roleLabel={b.user.roleLabel}
    employee={employee} branch={b.isSuper ? 'Head office (all branches)' : b.switchBranches.map((x) => `${x.code} — ${x.name}`).join(', ') || b.user.branchName} />
}
