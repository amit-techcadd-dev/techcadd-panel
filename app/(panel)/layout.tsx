import { redirect } from 'next/navigation'
import { BranchEmailPrompt } from '@/components/branch-email-prompt'
import { ForcedChangeScreen } from '@/components/change-password'
import { PanelShell } from '@/components/panel-shell'
import { branchEmailReady, canManageBranchEmail, getBranchEmail } from '@/lib/config/store'
import { loadPanelBase } from '@/lib/panel/base'

export const dynamic = 'force-dynamic'

// The frame around every panel page. Each page under (panel)/ is its own URL and loads only its own data.
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const b = await loadPanelBase()
  if (b.mustChange) return <ForcedChangeScreen name={b.session.name} />
  if (b.session.role === 'student') redirect('/') // students have their own portal
  // a branch manager whose branch has no mail server of its own is asked to set one up
  const askEmail = !b.isSuper && canManageBranchEmail(b.actor) && !branchEmailReady(await getBranchEmail(b.actor.branchId!))
  return (
    <PanelShell user={b.user} modules={b.modules} branches={b.switchBranches} isSuper={b.isSuper} actingBranchId={b.actor.branchId}>
      {children}
      {askEmail && <BranchEmailPrompt branchName={b.user.branchName} />}
    </PanelShell>
  )
}
