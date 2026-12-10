import { createBranchAction } from '@/app/actions'
import { mayGrant } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { branchWebsites } from '@/lib/db/schema'
import { listBranches, setupOverview } from '@/modules/branches/service'
import { listRoles } from '@/modules/roles/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const urls = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : [])

// Staff app → Branches (as app/(panel)/branches): head office sees every branch, anyone else their own, each with its
// code, address, contact, websites and setup progress (active, or setting up · %); the staff roles this person may give
// a new team member; and whether they may add a branch or remove one (head office only).
export const GET = staffRoute('Branches', async ({ ctx: { actor, ok, isSuper } }) => {
  const d = await withTenant(actor, async (tx) => ({
    branches: await listBranches(tx),
    pct: isSuper ? await setupOverview(tx) : ({} as Record<string, number>),
    roles: await listRoles(tx),
    // every website of each branch (the main one first)
    sites: await tx.select({ branchId: branchWebsites.branchId, url: branchWebsites.url }).from(branchWebsites).orderBy(branchWebsites.sort, branchWebsites.createdAt),
  }))
  return plain({
    rows: d.branches.map((b) => ({
      id: b.id, code: b.code, name: b.name, city: b.city, address: b.address, phone: b.phone, state: b.state, pincode: b.pincode, email: b.email,
      certCode: b.certCode, websiteUrl: b.websiteUrl, status: b.status, setupPct: d.pct[b.id] ?? 0,
      websites: d.sites.filter((w) => w.branchId === b.id).map((w) => w.url),
    })),
    roles: d.roles
      .filter((r) => r.kind === 'staff' && mayGrant({ isSuper, perms: actor.perms ?? [] }, r))
      .map((r) => ({ key: r.key, name: r.name, description: r.description })),
    roleNames: Object.fromEntries(d.roles.map((r) => [r.key, r.name])),
    isSuper,
    can: { add: ok('create', 'branch'), delete: ok('delete', 'branch') && isSuper },
  })
})

// Staff app → Add branch: step 1 of 3, the branch's details (createBranchAction). { city, name, address, state,
// pincode, phone, email, certCode, websiteUrls: [...] }. The code is set from the city; a branch admin login is
// prepared for the branch e-mail and sent when the branch is activated. Returns { id, code }.
export const POST = staffRoute('Branches', async ({ req }) => {
  const b = await body(req)
  return unwrap(await createBranchAction({
    city: text(b.city), name: text(b.name), address: text(b.address), state: text(b.state), pincode: text(b.pincode), phone: text(b.phone), email: text(b.email),
    certCode: text(b.certCode) || null, websiteUrls: urls(b.websiteUrls),
  }))
})
