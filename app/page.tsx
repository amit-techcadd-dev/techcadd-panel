import ErpShell, { type ShellData, type ShellUser } from '@/components/erp-shell'
import { getActor } from '@/lib/auth/current'
import { can, mayGrant } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches, listTrainers, myClasses, timetable } from '@/modules/academics/service'
import { listBranches } from '@/modules/branches/service'
import { certificatePage } from '@/modules/certificates/service'
import { listCourses, loadCatalogs } from '@/modules/catalog/service'
import { listCallsPage, listEnquiries } from '@/modules/enquiries/service'
import { listFeesPage } from '@/modules/fees/service'
import { listRegistrations } from '@/modules/registrations/service'
import { dashboard, reports, summaries } from '@/modules/reports/service'
import { listNotifications } from '@/modules/notifications/service'
import { ForcedChangeScreen } from '@/components/change-password'
import { StudentPortal } from '@/components/student-portal'
import { myPortal } from '@/modules/portal/service'
import { listRules } from '@/modules/settings/service'
import { listUsers } from '@/modules/users/service'
import { listRoles } from '@/modules/roles/service'
import { listTelecallers } from '@/modules/leads/service'
import { systemAlerts } from '@/modules/ops/status'

export const dynamic = 'force-dynamic'

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
const none = { rows: [], total: 0 }

export default async function Page() {
  const { session: s, actor, mustChange } = await getActor({ allowMustChange: true })
  if (mustChange) return <ForcedChangeScreen name={s.name} />
  const isSuper = s.role === 'super_admin'
  // Live permissions: the union of every role this person holds, read from the roles table on each request.
  const ok = (a: Parameters<typeof can>[1], r: Parameters<typeof can>[2]) => can(actor, a, r)
  // A super admin who picked a branch sees that branch's numbers; otherwise everything.
  const scope = actor.branchId

  // Students get their own page. The database only returns their own rows (see student RLS), whatever this code asks for.
  if (s.role === 'student') {
    const { items, classes } = await withTenant(actor, async (tx) => ({ items: await myPortal(tx, actor), classes: await myClasses(tx, actor) }))
    return <StudentPortal name={s.name} items={items} classes={classes} />
  }

  const d = await withTenant(actor, async (tx) => {
    // One database connection = one query at a time. These run in sequence on purpose
    // (running them with Promise.all on the same transaction is deprecated in pg and breaks in pg 9).
    const branches = await listBranches(tx)
    const catalogs = await loadCatalogs(tx)
    const PAGE = { limit: 25 }
    const enq = ok('read', 'enquiry') ? await listEnquiries(tx, actor, PAGE) : none
    const regs = ok('read', 'registration') ? await listRegistrations(tx, actor, PAGE) : none
    const fees = ok('read', 'fee') ? await listFeesPage(tx, actor, PAGE) : none
    const batches = ok('read', 'batch') ? await listBatches(tx, actor) : []
    const tt = ok('read', 'batch') ? await timetable(tx, actor) : []
    const trainers = await listTrainers(tx)
    const certs = ok('read', 'certificate') ? await certificatePage(tx, actor, PAGE) : none
    const courses = await listCourses(tx)
    const calls = ok('read', 'call') ? await listCallsPage(tx, actor, PAGE) : none
    const dash = ok('read', 'report') ? await dashboard(tx, actor, scope) : null
    const rep = ok('read', 'report') ? await reports(tx, actor, scope) : null
    const staff = ok('read', 'user') ? await listUsers(tx, actor) : []
    const roleRows = await listRoles(tx)
    const myLeads = ok('read', 'lead') ? await listEnquiries(tx, actor, { ...PAGE, mine: true }) : none
    const telecallers = ok('assign', 'lead') ? await listTelecallers(tx, actor) : []
    const rules = await listRules(tx)
    const notes = ok('read', 'report') ? await listNotifications(tx, actor) : null
    const sums = await summaries(tx, actor)
    const alerts = await systemAlerts(tx, actor)
    return { myLeads, telecallers, roleRows, tt, alerts, branches, catalogs, enq, regs, fees, batches, trainers, certs, courses, calls, dash, rep, staff, rules, notes, sums }
  })

  const acting = d.branches.find((b) => b.id === actor.branchId)
  const branchName = isSuper ? acting?.name ?? 'All branches' : s.branchName ?? 'Branch'

  const modules: ShellData['modules'] = ['Dashboard', 'Settings']
  if (ok('read', 'call')) modules.push('Random Call')
  if (ok('read', 'enquiry')) modules.push('Enquiry', 'Enquiry Update')
  if (ok('read', 'lead')) modules.push('My Leads')
  if (ok('assign', 'lead')) modules.push('Lead Distribution')
  if (ok('read', 'registration')) modules.push('Registration', 'Registration Update')
  if (ok('read', 'fee')) modules.push('Fees')
  if (ok('read', 'certificate')) modules.push('Students')
  if (ok('read', 'batch')) modules.push('Attendance', 'Timetable')
  modules.push('Courses')
  if (ok('read', 'report')) modules.push('Reports')
  if (ok('read', 'user')) modules.push('Users & Staff')
  if (ok('read', 'role')) modules.push('Roles & Permissions')

  const user: ShellUser = {
    id: s.userId,
    name: s.name,
    initials: initials(s.name),
    roleLabel: actor.roles?.map((k) => d.roleRows.find((r) => r.key === k)?.name ?? k).join(' · ') ?? s.role,
    branchName,
    branchInitials: acting ? acting.code.slice(0, 2) : initials(branchName),
    branchSub: isSuper ? 'Head office' : 'Branch',
    hasBranch: !!actor.branchId,
  }

  const shell: ShellData = {
    modules, isSuper, actingBranchId: actor.branchId,
    branches: d.branches.map((b) => ({ id: b.id, code: b.code, name: b.name, city: b.city, address: b.address, phone: b.phone, state: b.state, pincode: b.pincode, email: b.email, certCode: b.certCode })),
    catalogs: d.catalogs,
    dashboard: d.dash, reports: d.rep, notifications: d.notes, systemAlerts: d.alerts,
    calls: d.calls.rows.map((c) => ({ ...c, calledAt: c.calledAt.toISOString(), followUpDate: c.followUpDate ?? null })), callsTotal: d.calls.total,
    summaries: d.sums,
    enquiries: d.enq.rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), nextFollowUp: r.nextFollowUp ?? null })),
    enquiriesTotal: d.enq.total,
    registrations: d.regs.rows.map((r) => ({ ...r, enrollmentDate: String(r.enrollmentDate) })),
    registrationsTotal: d.regs.total,
    fees: d.fees.rows, feesTotal: d.fees.total, batches: d.batches, trainers: d.trainers, timetable: d.tt,
    certificates: d.certs.rows, certificatesTotal: d.certs.total, courses: d.courses, staff: d.staff, rules: d.rules,
    roles: d.roleRows,
    myLeads: d.myLeads.rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), nextFollowUp: r.nextFollowUp ?? null })), myLeadsTotal: d.myLeads.total,
    telecallers: d.telecallers,
    roleOpts: d.roleRows.map((r) => ({ key: r.key, name: r.name, kind: r.kind, description: r.description, grantable: mayGrant({ isSuper, perms: actor.perms ?? [] }, r) })),
    can: {
      createCall: ok('create', 'call'), promoteCall: ok('create', 'enquiry'),
      createEnquiry: ok('create', 'enquiry'), updateEnquiry: ok('update', 'enquiry'),
      createRegistration: ok('create', 'registration'), updateRegistration: ok('update', 'registration'), reactivateRegistration: ok('approve', 'registration'),
      collectFees: ok('create', 'fee'), discount: ok('create', 'fee') || ok('approve', 'fee'),
      createBatch: ok('create', 'batch'), markAttendance: ok('create', 'attendance'), approveCapstone: ok('update', 'assessment'),
      requestCertificate: ok('create', 'certificate'), approveCertificate: ok('approve', 'certificate'), clearCertificate: ok('clear', 'certificate'),
      createCourse: ok('create', 'catalog'), createUser: ok('create', 'user'), editUser: ok('update', 'user'), editRules: ok('update', 'setting'), editRoles: ok('update', 'role'),
    },
  }
  return <ErpShell user={user} data={shell} />
}
