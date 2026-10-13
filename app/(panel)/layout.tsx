import { redirect } from 'next/navigation'
import { BranchEmailPrompt } from '@/components/branch-email-prompt'
import { ForcedChangeScreen } from '@/components/change-password'
import { PanelShell } from '@/components/panel-shell'
import { canManageBranchEmail, needsBranchEmail } from '@/lib/config/store'
import { loadPanelBase } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { todaysBirthdays } from '@/modules/notifications/birthday'
import { BirthdayToast } from '@/components/birthday-toast'

export const dynamic = 'force-dynamic'

// The frame around every panel page. Each page under (panel)/ is its own URL and loads only its own data.
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const b = await loadPanelBase()
  if (b.mustChange) return <ForcedChangeScreen name={b.session.name} />
  if (b.session.role === 'student') redirect('/') // students have their own portal
  // a branch with no mail server of its own works only once it is set up: its staff are told on every page
  const askEmail = await needsBranchEmail(b.actor)
  // students whose birthday it is today, shown bottom-right to the staff who look after them
  const birthdays = b.ok('read', 'registration') ? await withTenant(b.actor, (tx) => todaysBirthdays(tx)).catch(() => []) : []
  return (
    <PanelShell user={b.user} modules={b.modules} branches={b.switchBranches} isSuper={b.isSuper} actingBranchId={b.actor.branchId}>
      {children}
      {birthdays.length > 0 && <BirthdayToast people={birthdays} today={todayIST()} showBranch={b.isSuper && !b.actor.branchId} />}
      {askEmail && <BranchEmailPrompt branchName={b.user.branchName} canSetUp={canManageBranchEmail(b.actor)} />}
    </PanelShell>
  )
}
