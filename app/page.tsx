import ErpShell, { type ShellData, type ShellUser } from '@/components/erp-shell'
import { getActor } from '@/lib/auth/current'
import { can } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { listBranches } from '@/modules/branches/service'
import { listCourses, loadCatalogs } from '@/modules/catalog/service'
import { listEnquiries } from '@/modules/enquiries/service'
import { listBatches, listTrainers } from '@/modules/academics/service'
import { certificateOverview } from '@/modules/certificates/service'
import { listFees } from '@/modules/fees/service'
import { listRegistrations } from '@/modules/registrations/service'

export const dynamic = 'force-dynamic'

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin', branch_manager: 'Branch Manager', counselor: 'Counselor', front_desk: 'Front Desk',
  accountant: 'Accountant', trainer: 'Trainer', student: 'Student',
}
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

export default async function Page() {
  const { session: s, actor } = await getActor()
  const isSuper = s.role === 'super_admin'
  const mayReadEnquiries = can(s.roles, 'read', 'enquiry')

  const data = await withTenant(actor, async (tx) => {
    const [branches, catalogs, enq, regs, fees, batches, trainers, certs, courseRows] = await Promise.all([
      listBranches(tx),
      loadCatalogs(tx),
      mayReadEnquiries ? listEnquiries(tx, actor, { limit: 100 }) : Promise.resolve({ rows: [], total: 0 }),
      can(s.roles, 'read', 'registration') ? listRegistrations(tx, actor, { limit: 100 }) : Promise.resolve({ rows: [], total: 0 }),
      can(s.roles, 'read', 'fee') ? listFees(tx, actor, { limit: 200 }) : Promise.resolve([]),
      can(s.roles, 'read', 'batch') ? listBatches(tx, actor) : Promise.resolve([]),
      listTrainers(tx),
      can(s.roles, 'read', 'certificate') ? certificateOverview(tx, actor) : Promise.resolve([]),
      listCourses(tx),
    ])
    return { branches, catalogs, enq, regs, fees, batches, trainers, certs, courseRows }
  })

  const acting = data.branches.find((b) => b.id === actor.branchId)
  const branchName = isSuper ? acting?.name ?? 'All branches' : s.branchName ?? 'Branch'

  const user: ShellUser = {
    name: s.name,
    initials: initials(s.name),
    roleLabel: ROLE_LABEL[s.role] ?? s.role,
    branchName,
    branchInitials: acting ? acting.code.slice(0, 2) : initials(branchName),
    branchSub: isSuper ? 'Head office' : 'Branch',
    hasBranch: !!actor.branchId,
  }
  const shell: ShellData = {
    catalogs: data.catalogs,
    enquiries: data.enq.rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      nextFollowUp: r.nextFollowUp ?? null,
    })),
    enquiriesTotal: data.enq.total,
    registrations: data.regs.rows.map((r) => ({ ...r, enrollmentDate: String(r.enrollmentDate) })),
    registrationsTotal: data.regs.total,
    fees: data.fees,
    batches: data.batches,
    trainers: data.trainers,
    certificates: data.certs,
    courses: data.courseRows,
    students: data.regs.rows.filter((r) => r.status === 'active').map((r) => ({ id: r.id, label: `${r.regNo} · ${r.name}` })),
    canCreateBatch: can(s.roles, 'create', 'batch'),
    canMarkAttendance: can(s.roles, 'create', 'attendance'),
    canApproveCapstone: can(s.roles, 'update', 'assessment'),
    canRequestCertificate: can(s.roles, 'create', 'certificate'),
    canApproveCertificate: can(s.roles, 'approve', 'certificate'),
    canCreateCourse: can(s.roles, 'create', 'catalog'),
    canCollectFees: can(s.roles, 'create', 'fee'),
    canDiscount: can(s.roles, 'create', 'fee') || can(s.roles, 'approve', 'fee'),
    branches: data.branches.map((b) => ({ id: b.id, code: b.code, name: b.name, gstin: b.gstin, address: b.address, phone: b.phone })),
    actingBranchId: actor.branchId,
    isSuper,
    canCreateEnquiry: can(s.roles, 'create', 'enquiry'),
    canUpdateEnquiry: can(s.roles, 'update', 'enquiry'),
    canCreateRegistration: can(s.roles, 'create', 'registration'),
    canUpdateRegistration: can(s.roles, 'update', 'registration'),
    canReactivateRegistration: can(s.roles, 'approve', 'registration'),
  }
  return <ErpShell user={user} data={shell} />
}
