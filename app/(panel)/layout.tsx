import { redirect } from 'next/navigation'
import { BranchEmailPrompt } from '@/components/branch-email-prompt'
import { ForcedChangeScreen } from '@/components/change-password'
import { PanelShell } from '@/components/panel-shell'
import { cached } from '@/lib/cache'
import { canManageBranchEmail, needsBranchEmail } from '@/lib/config/store'
import { loadPanelBase } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { todaysBirthdays } from '@/modules/notifications/birthday'
import { BirthdayToast } from '@/components/birthday-toast'
import { EXPORTS } from '@/modules/exports/lists'
import { getNavLayout } from '@/modules/users/nav'
import { uploadKinds } from '@/modules/import/bulk'
import { maintenance } from '@/lib/maintenance'
import { cookies } from 'next/headers'
import { asCurrency, asLang, asTheme, CURRENCY_COOKIE, LANG_COOKIE, THEME_COOKIE } from '@/lib/display'

export const dynamic = 'force-dynamic'

// The frame around every panel page. Each page under (panel)/ is its own URL and loads only its own data.
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const b = await loadPanelBase()
  if (b.mustChange) return <ForcedChangeScreen name={b.session.name} />
  if (b.session.role === 'student') redirect('/') // students have their own portal
  if (b.session.role === 'b2b_partner') redirect('/partner') // and B2B partners theirs
  if (b.session.role === 'campus_contact') redirect('/campus') // and college contacts theirs
  const a = b.actor, today = todayIST()
  const jar = await cookies()
  const display = { theme: asTheme(jar.get(THEME_COOKIE)?.value), lang: asLang(jar.get(LANG_COOKIE)?.value), currency: asCurrency(jar.get(CURRENCY_COOKIE)?.value) }
  const [askEmail, birthdays, navLayout, mt] = await Promise.all([
    // a branch with no mail server of its own works only once it is set up: its staff are told on every page
    needsBranchEmail(a),
    // students whose birthday it is today, shown bottom-right to the staff who look after them (who sees whom depends
    // on the login, so the cache key carries all of it)
    b.ok('read', 'registration')
      ? cached(`birthdays:${today}:${a.userId}:${a.role}:${a.branchId}:${!!a.ownOnly}`, () => withTenant(a, (tx) => todaysBirthdays(tx, today)), 10 * 60_000).catch(() => [])
      : [],
    // how this person arranged their menu, or the menu admin set for their role (null: the standard one)
    cached(`nav:${a.userId}:${a.role}`, () => withTenant(a, (tx) => getNavLayout(tx, a)), 10 * 60_000).catch(() => ({ layout: null, fixed: false, role: null })),
    maintenance(),
  ])
  return (
    <PanelShell user={b.user} modules={b.modules} navLayout={navLayout.layout} navFixed={navLayout.fixed} maintenanceOn={mt.on && b.isSuper} display={display}
      uploads={{ kinds: uploadKinds(a), isSuper: b.isSuper, branches: b.isSuper ? b.branches.map((x) => ({ id: x.id, name: x.name })) : [], actingBranchId: a.branchId, followUps: { calls: b.ok('followup', 'call'), leads: b.ok('followup', 'enquiry') } }} branches={b.switchBranches} isSuper={b.isSuper} actingBranchId={b.actor.branchId}
      exports={Object.entries(EXPORTS).filter(([, d]) => b.modules.includes(d.module) && b.ok(d.perm[0], d.perm[1])).map(([k]) => k)}>
      {children}
      {birthdays.length > 0 && <BirthdayToast people={birthdays} today={today} showBranch={b.isSuper && !b.actor.branchId} />}
      {askEmail && <BranchEmailPrompt branchName={b.user.branchName} canSetUp={canManageBranchEmail(b.actor)} />}
    </PanelShell>
  )
}
