import ErpShell, { type ShellData, type ShellUser } from '@/components/erp-shell'
import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { listBatches, listTrainers } from '@/modules/academics/service'
import { listBranches } from '@/modules/branches/service'
import { certificateOverview } from '@/modules/certificates/service'
import { listCourses, loadCatalogs } from '@/modules/catalog/service'
import { listCalls, listEnquiries } from '@/modules/enquiries/service'
import { listFees } from '@/modules/fees/service'
import { listRegistrations } from '@/modules/registrations/service'
import { dashboard, reports } from '@/modules/reports/service'
import { listNotifications } from '@/modules/notifications/service'
import { StudentPortal } from '@/components/student-portal'
import { myPortal } from '@/modules/portal/service'
import { listRules } from '@/modules/settings/service'
import { listUsers } from '@/modules/users/service'

export const dynamic = 'force-dynamic'

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin', branch_manager: 'Branch Manager', counselor: 'Counselor', front_desk: 'Front Desk',
  accountant: 'Accountant', trainer: 'Trainer', student: 'Student',
}
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
const none = { rows: [], total: 0 }

export default async function Page() {
  const { session: s, actor } = await getActor()
  const isSuper = s.role === 'super_admin'
  const ok = (a: Parameters<typeof can>[1], r: Parameters<typeof can>[2]) => can(s.roles, a, r)
  // A super admin who picked a branch sees that branch's numbers; otherwise everything.
  const scope = actor.branchId

  // Students get their own page. The database only returns their own rows (see student RLS), whatever this code asks for.
  if (s.role === 'student') {
    const items = await withTenant(actor, (tx) => myPortal(tx, actor))
    return <StudentPortal name={s.name} items={items} />
  }

  const d = await withTenant(actor, async (tx) => {
    const [branches, catalogs, enq, regs, fees, batches, trainers, certs, courses, calls, dash, rep, staff, rules, notes] = await Promise.all([
      listBranches(tx),
      loadCatalogs(tx),
      ok('read', 'enquiry') ? listEnquiries(tx, actor, { limit: 100 }) : Promise.resolve(none),
      ok('read', 'registration') ? listRegistrations(tx, actor, { limit: 100 }) : Promise.resolve(none),
      ok('read', 'fee') ? listFees(tx, actor, { limit: 200 }) : Promise.resolve([]),
      ok('read', 'batch') ? listBatches(tx, actor) : Promise.resolve([]),
      listTrainers(tx),
      ok('read', 'certificate') ? certificateOverview(tx, actor) : Promise.resolve([]),
      listCourses(tx),
      ok('read', 'call') ? listCalls(tx, actor) : Promise.resolve([]),
      ok('read', 'report') ? dashboard(tx, actor, scope) : Promise.resolve(null),
      ok('read', 'report') ? reports(tx, actor, scope) : Promise.resolve(null),
      ok('read', 'user') ? listUsers(tx, actor) : Promise.resolve([]),
      listRules(tx),
      ok('read', 'report') ? listNotifications(tx, actor) : Promise.resolve(null),
    ])
    return { branches, catalogs, enq, regs, fees, batches, trainers, certs, courses, calls, dash, rep, staff, rules, notes }
  })

  const acting = d.branches.find((b) => b.id === actor.branchId)
  const branchName = isSuper ? acting?.name ?? 'All branches' : s.branchName ?? 'Branch'

  const modules: ShellData['modules'] = ['Dashboard', 'Settings']
  if (ok('read', 'call')) modules.push('Random Call')
  if (ok('read', 'enquiry')) modules.push('Enquiry', 'Enquiry Update')
  if (ok('read', 'registration')) modules.push('Registration', 'Registration Update')
  if (ok('read', 'fee')) modules.push('Fees')
  if (ok('read', 'certificate')) modules.push('Students')
  if (ok('read', 'batch')) modules.push('Attendance')
  modules.push('Courses')
  if (ok('read', 'report')) modules.push('Reports')
  if (ok('read', 'user')) modules.push('Users & Staff')

  const user: ShellUser = {
    id: s.userId,
    name: s.name,
    initials: initials(s.name),
    roleLabel: ROLE_LABEL[s.role] ?? s.role,
    branchName,
    branchInitials: acting ? acting.code.slice(0, 2) : initials(branchName),
    branchSub: isSuper ? 'Head office' : 'Branch',
    hasBranch: !!actor.branchId,
  }

  const shell: ShellData = {
    modules, isSuper, actingBranchId: actor.branchId,
    branches: d.branches.map((b) => ({ id: b.id, code: b.code, name: b.name, gstin: b.gstin, address: b.address, phone: b.phone })),
    catalogs: d.catalogs,
    dashboard: d.dash, reports: d.rep, notifications: d.notes,
    calls: d.calls.map((c) => ({ ...c, calledAt: c.calledAt.toISOString(), followUpDate: c.followUpDate ?? null })),
    enquiries: d.enq.rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), nextFollowUp: r.nextFollowUp ?? null })),
    enquiriesTotal: d.enq.total,
    registrations: d.regs.rows.map((r) => ({ ...r, enrollmentDate: String(r.enrollmentDate) })),
    registrationsTotal: d.regs.total,
    fees: d.fees, batches: d.batches, trainers: d.trainers,
    students: d.regs.rows.filter((r) => r.status === 'active').map((r) => ({ id: r.id, label: `${r.regNo} · ${r.name}` })),
    certificates: d.certs, courses: d.courses, staff: d.staff, rules: d.rules,
    can: {
      createCall: ok('create', 'call'), promoteCall: ok('create', 'enquiry'),
      createEnquiry: ok('create', 'enquiry'), updateEnquiry: ok('update', 'enquiry'),
      createRegistration: ok('create', 'registration'), updateRegistration: ok('update', 'registration'), reactivateRegistration: ok('approve', 'registration'),
      collectFees: ok('create', 'fee'), discount: ok('create', 'fee') || ok('approve', 'fee'),
      createBatch: ok('create', 'batch'), markAttendance: ok('create', 'attendance'), approveCapstone: ok('update', 'assessment'),
      requestCertificate: ok('create', 'certificate'), approveCertificate: ok('approve', 'certificate'),
      createCourse: ok('create', 'catalog'), createUser: ok('create', 'user'), editUser: ok('update', 'user'), editRules: ok('update', 'setting'),
    },
  }
  return <ErpShell user={user} data={shell} />
}
