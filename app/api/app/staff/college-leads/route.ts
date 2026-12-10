import { addCollegeLeadAction } from '@/app/campus-actions'
import { withTenant } from '@/lib/db/withTenant'
import { listBranches } from '@/modules/branches/service'
import { listCollegeLeads, type CollegeLeadInput } from '@/modules/college-leads/service'
import { isMobile } from '@/modules/people/phone'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const SIZE = 25
const p = (url: URL, k: string, max = 100) => (url.searchParams.get(k) ?? '').trim().slice(0, max)

// Staff app → College Leads (app/(panel)/college-leads): quiz and seminar sign-ups, open-link sign-ups and leads added
// by hand, by the panel's own service (head office: every one; a branch: its own, by RLS). ?q= (name, phone, e-mail,
// college, site) · college= (a college id) · source=quiz|event|signup|manual|upload · quiz=taken|passed|failed ·
// state=waiting|placed|problem · offset= . With the colleges & sites, the branches a lead can be sent to, and the ticks.
export const GET = staffRoute('College Leads', async ({ ctx: { actor, ok, isSuper }, url }) => {
  const offset = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0))
  const d = await withTenant(actor, async (tx) => ({
    list: await listCollegeLeads(tx, actor, { college: p(url, 'college') || undefined, source: p(url, 'source') || undefined, quiz: p(url, 'quiz') || undefined, state: p(url, 'state') || undefined, q: p(url, 'q') || undefined, limit: SIZE, offset }),
    branches: ok('assign', 'collegelead') ? (await listBranches(tx)).filter((b) => b.status === 'active').map((b) => ({ id: b.id, code: b.code, name: b.name })) : [],
  }))
  return plain({
    rows: d.list.rows.map((r) => ({ ...r, mobile: isMobile(r.phone) })), total: d.list.total, sites: d.list.sites, branches: d.branches, size: SIZE, offset, isHeadOffice: isSuper,
    can: { add: ok('create', 'collegelead'), assign: ok('assign', 'collegelead'), edit: ok('update', 'collegelead'), delete: ok('delete', 'collegelead'), openLead: ok('read', 'enquiry') },
  })
})

// Staff app → Add lead (the page's Add a college lead form: addCollegeLeadAction). Body: collegeId (or collegeName),
// name, phone, email, course, department, yearOfStudy, location, message, branchId (head office). Returns { status }.
export const POST = staffRoute('College Leads', async ({ req }) => {
  const b = await body(req)
  return unwrap(await addCollegeLeadAction(b as CollegeLeadInput)) ?? null
})
