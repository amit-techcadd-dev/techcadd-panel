import { withTenant } from '@/lib/db/withTenant'
import { certificatePage } from '@/modules/certificates/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const STATUSES = ['active', 'on_hold', 'discontinued', 'completed', 'transferred']
const CERT = ['eligible', 'blocked', 'pending', 'issued', 'revoked']
const SIZE = 25

// Staff app → Students: every student as the panel's Students page lists them (certificatePage: the same scope, search
// by name, phone, registration ID, certificate no., batch or trainer). ?q=; ?status=; ?cert=eligible|blocked|pending|issued|revoked;
// ?page= (0 = first). Fees only with "See their fees", phone only with "See personal details", as on the page.
export const GET = staffRoute('Students', async ({ ctx: { actor, ok }, url }) => {
  const sp = url.searchParams
  const q = (sp.get('q') ?? '').trim().slice(0, 100)
  const status = sp.get('status') ?? '', cert = sp.get('cert') ?? ''
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const f: Record<string, string> = {}
  if (STATUSES.includes(status)) f.status = status
  if (CERT.includes(cert)) f.cert = cert
  const d = await withTenant(actor, (tx) => certificatePage(tx, actor, { query: { q, f, size: SIZE }, limit: SIZE, offset: page * SIZE, summary: true }))
  return plain({
    total: d.total, summary: d.summary ?? null, page, size: SIZE,
    rows: d.rows.map((r) => ({
      registrationId: r.registrationId, regNo: r.regNo, name: r.name, course: r.course, status: r.status, statusNote: r.statusNote,
      eligible: r.eligibility.eligible, reasons: r.eligibility.reasons, attendancePct: r.eligibility.attendancePct, sessionsTotal: r.eligibility.sessionsTotal,
      requestStatus: r.requestStatus, certNo: r.certNo, revoked: r.revoked, hasLogin: r.hasLogin, fee: r.fee, phone: r.phone, joined: r.joined, ends: r.ends,
      batches: r.batches, branch: r.branch,
    })),
    can: { fees: ok('read', 'fee'), registrations: ok('read', 'registration'), collect: ok('create', 'fee') },
  })
})
