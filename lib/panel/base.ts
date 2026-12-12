import 'server-only'
// What every panel page needs: who is signed in (live roles/permissions), their menu, and the branch list.
// Wrapped in React cache(): the layout and the page share ONE load per request.
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { getActor } from '@/lib/auth/current'
import { can, type Action, type Resource } from '@/lib/auth/permissions'
import { cached } from '@/lib/cache'
import { withTenant } from '@/lib/db/withTenant'
import { listBranches, setupOverview } from '@/modules/branches/service'
import { listRoles } from '@/modules/roles/service'
import { MODULES, type ModuleKey } from './modules'

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

export const loadPanelBase = cache(async () => {
  const { session: s, actor, mustChange, myBranches } = await getActor({ allowMustChange: true })
  // a B2B partner has no branch and no staff pages: their portal, before anything of the panel loads
  if (s.role === 'b2b_partner') redirect('/partner')
  if (s.role === 'campus_contact') redirect('/campus')
  const isSuper = s.role === 'super_admin'
  const ok = (a: Action, r: Resource) => can(actor, a, r)
  // Kept in the shared cache (lib/cache.ts): each key holds everything that decides what the database shows for it.
  // Branches: head office sees them all, anyone else their own branch (branches_read). Role user counts follow who asks.
  const [branches, setupPct, roleRows] = await Promise.all([
    // whoever hands leads out to branches sees every branch (migration 0186): their own cache entry
    cached(`branches:${isSuper ? '*' : actor.branchId}:${ok('assign', 'weblead') || ok('assign', 'collegelead') || ok('assign', 'b2b') ? 'send' : 'own'}`, () => withTenant(actor, listBranches)),
    isSuper ? cached('setup-pct', () => withTenant(actor, setupOverview)) : ({} as Record<string, number>),
    cached(`roles:${actor.userId}:${actor.role}:${actor.branchId}:${!!actor.ownOnly}`, () => withTenant(actor, listRoles)),
  ])
  const base = { branches, setupPct, roleRows }
  const acting = base.branches.find((b) => b.id === actor.branchId)
  // the name from the live branch (the session's copy is as old as the sign-in)
  const branchName = isSuper ? acting?.name ?? 'All branches' : acting?.name ?? myBranches.find((b) => b.id === actor.branchId)?.name ?? (actor.branchId ? 'Branch' : 'All branches')
  const modules = MODULES.filter((m) => m.allowed(ok) && (!m.headOffice || isSuper)).map((m) => m.key)
  return {
    session: s, actor, mustChange, isSuper, ok, modules,
    roleRows: base.roleRows,
    // The branches the sidebar lets this person switch between: all for a super admin, their own for shared staff.
    switchBranches: isSuper ? base.branches.map((b) => ({ id: b.id, code: b.code, name: b.name })) : myBranches,
    needsBranch: !actor.branchId,
    branches: base.branches.map((b) => ({ id: b.id, code: b.code, name: b.name, city: b.city, address: b.address, phone: b.phone, state: b.state, pincode: b.pincode, email: b.email, certCode: b.certCode, websiteUrl: b.websiteUrl, status: b.status, setupPct: base.setupPct[b.id] ?? 0 })),
    user: {
      id: s.userId, name: s.name, email: s.email, initials: initials(s.name),
      roleLabel: actor.roles?.map((k) => base.roleRows.find((r) => r.key === k)?.name ?? k).join(' · ') ?? s.role,
      branchName, branchInitials: acting ? acting.code.slice(0, 2) : initials(branchName),
      branchSub: isSuper || !actor.branchId ? 'Head office' : 'Branch', hasBranch: !!actor.branchId,
    },
  }
})
export type PanelBase = Awaited<ReturnType<typeof loadPanelBase>>

/** For a page: the signed-in staff member, or a redirect when this page is not theirs. */
export async function requirePage(key: ModuleKey) {
  const b = await loadPanelBase()
  if (b.session.role === 'b2b_partner') redirect('/partner')
  if (b.session.role === 'campus_contact') redirect('/campus')
  if (b.mustChange || b.session.role === 'student') redirect('/')
  if (!b.modules.includes(key)) redirect('/dashboard')
  return b
}
