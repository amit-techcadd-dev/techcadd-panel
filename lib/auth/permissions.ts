// SSOT for "who may do what". Roles are DATA (table `roles`, edited by a super admin on the Roles & permissions
// screen); this file defines the catalog of permissions and the DEFAULT roles that seed that table.
// Every server action checks can()/assertCan() against the actor's live permissions; the UI only hides.

export const RESOURCES = [
  'branch', 'user', 'role', 'catalog', 'setting',
  'call', 'enquiry', 'lead', 'registration', 'fee', 'receipt',
  'batch', 'attendance', 'assessment', 'certificate', 'report', 'audit',
] as const
export type Resource = (typeof RESOURCES)[number]
export const ACTIONS = ['read', 'create', 'update', 'approve', 'delete', 'clear', 'assign'] as const
export type Action = (typeof ACTIONS)[number]
export type Perm = `${Resource}:${Action}`

/** What each area means and which actions make sense for it (drives the permission grid). */
export const CATALOG: Record<Resource, { label: string; actions: Partial<Record<Action, string>> }> = {
  branch: { label: 'Branches', actions: { read: 'See', create: 'Add', update: 'Edit', delete: 'Delete' } },
  user: { label: 'Users & staff', actions: { read: 'See', create: 'Add', update: 'Edit / deactivate / reset password' } },
  role: { label: 'Roles & permissions', actions: { read: 'See', update: 'Create & edit roles' } },
  catalog: { label: 'Courses & lists', actions: { read: 'See', create: 'Add courses', update: 'Edit' } },
  setting: { label: 'Settings & rules', actions: { read: 'See', update: 'Edit' } },
  call: { label: 'Random calls', actions: { read: 'See', create: 'Log calls', update: 'Edit' } },
  enquiry: { label: 'Enquiries', actions: { read: 'See', create: 'Add', update: 'Edit / follow up', approve: 'Approve' } },
  lead: { label: 'Lead distribution', actions: { read: 'Work own lead queue', assign: 'Assign leads to telecallers' } },
  registration: { label: 'Admissions', actions: { read: 'See students', create: 'Admit / register', update: 'Edit / hold / discontinue / documents', approve: 'Re-activate discontinued' } },
  fee: { label: 'Fees', actions: { read: 'See fees & dues', create: 'Take payments / small discounts', approve: 'Approve large discounts' } },
  receipt: { label: 'Receipts', actions: { read: 'See / print' } },
  batch: { label: 'Batches & timetable', actions: { read: 'See', create: 'Add batches', update: 'Edit / add students' } },
  attendance: { label: 'Attendance', actions: { read: 'See', create: 'Mark' } },
  assessment: { label: 'Grades & capstone', actions: { read: 'See', create: 'Add grades', update: 'Approve capstone' } },
  certificate: { label: 'Certificates', actions: { read: 'See', create: 'Request', clear: 'Clear fees (accounts)', approve: 'Issue / reject / revoke' } },
  report: { label: 'Dashboard & reports', actions: { read: 'See' } },
  audit: { label: 'Audit log', actions: { read: 'See' } },
}
export const ALL_PERMS: Perm[] = RESOURCES.flatMap((r) => (Object.keys(CATALOG[r].actions) as Action[]).map((a) => `${r}:${a}` as Perm))

/** super = every permission, all branches. student = the student portal only. staff = what the role lists, in their branch. */
export type RoleKind = 'super' | 'staff' | 'student'
export type RoleDef = { key: string; name: string; description: string; kind: RoleKind; locked: boolean; perms: Perm[] }

const p = (r: Resource, ...a: Action[]) => a.map((x) => `${r}:${x}` as Perm)
export const DEFAULT_ROLES: RoleDef[] = [
  { key: 'super_admin', name: 'Super Admin', kind: 'super', locked: true, description: 'Head office. Everything, in every branch.', perms: ALL_PERMS },
  { key: 'branch_manager', name: 'Branch Manager', kind: 'staff', locked: false, description: 'Branch head: runs the whole branch, its staff and approvals.', perms: [
    ...p('user', 'read', 'create', 'update'), ...p('catalog', 'read'), ...p('setting', 'read'), ...p('call', 'read', 'create', 'update'),
    ...p('enquiry', 'read', 'create', 'update', 'approve'), ...p('lead', 'read', 'assign'), ...p('registration', 'read', 'create', 'update', 'approve'),
    ...p('fee', 'read', 'approve'), ...p('receipt', 'read'), ...p('batch', 'read', 'create', 'update'), ...p('attendance', 'read'), ...p('assessment', 'read'),
    ...p('certificate', 'read', 'create', 'clear', 'approve'), ...p('report', 'read'), ...p('audit', 'read')] },
  { key: 'academic_manager', name: 'Academic Manager', kind: 'staff', locked: false, description: 'Courses, batches, timetable, trainers, attendance, grades and certificates.', perms: [
    ...p('catalog', 'read', 'create', 'update'), ...p('registration', 'read'), ...p('batch', 'read', 'create', 'update'), ...p('attendance', 'read', 'create'),
    ...p('assessment', 'read', 'create', 'update'), ...p('certificate', 'read', 'create', 'approve'), ...p('report', 'read')] },
  { key: 'counselor', name: 'Counselor', kind: 'staff', locked: false, description: 'Enquiries and admissions; issues the digital certificate once accounts has cleared the fees.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'create', 'update'), ...p('enquiry', 'read', 'create', 'update'), ...p('registration', 'read', 'create', 'update'),
    ...p('batch', 'read'), ...p('attendance', 'read'), ...p('certificate', 'read', 'create', 'approve')] },
  { key: 'telecaller', name: 'Telecaller', kind: 'staff', locked: false, description: 'Calls the leads assigned to them (from any branch) and records the outcome.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'create', 'update'), ...p('enquiry', 'read', 'create', 'update'), ...p('lead', 'read')] },
  { key: 'accountant', name: 'Accountant', kind: 'staff', locked: false, description: 'Fees, payments and receipts; clears fees before a certificate can be issued.', perms: [
    ...p('catalog', 'read'), ...p('enquiry', 'read'), ...p('registration', 'read'), ...p('fee', 'read', 'create'), ...p('receipt', 'read'),
    ...p('certificate', 'read', 'clear'), ...p('report', 'read')] },
  { key: 'trainer', name: 'Trainer', kind: 'staff', locked: false, description: 'Their own batches: attendance, grades and capstone sign-off.', perms: [
    ...p('catalog', 'read'), ...p('registration', 'read'), ...p('batch', 'read'), ...p('attendance', 'read', 'create'), ...p('assessment', 'read', 'create', 'update'), ...p('certificate', 'read')] },
  { key: 'support', name: 'Support Team', kind: 'staff', locked: false, description: 'Read-only view of students, fees, receipts and certificates to answer questions.', perms: [
    ...p('catalog', 'read'), ...p('enquiry', 'read'), ...p('registration', 'read'), ...p('fee', 'read'), ...p('receipt', 'read'),
    ...p('batch', 'read'), ...p('attendance', 'read'), ...p('certificate', 'read')] },
  { key: 'helpdesk', name: 'Student Help Desk', kind: 'staff', locked: false, description: 'Helps enrolled students: their fees, receipts, attendance and certificate requests.', perms: [
    ...p('catalog', 'read'), ...p('registration', 'read'), ...p('fee', 'read'), ...p('receipt', 'read'), ...p('batch', 'read'), ...p('attendance', 'read'),
    ...p('certificate', 'read', 'create')] },
  { key: 'front_desk', name: 'Front Desk', kind: 'staff', locked: false, description: 'Walk-ins: logs calls and enquiries.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'create', 'update'), ...p('enquiry', 'read', 'create', 'update')] },
  { key: 'student', name: 'Student', kind: 'student', locked: true, description: 'Student portal: own fees, receipts, classes and certificate.', perms: [
    ...p('fee', 'read'), ...p('receipt', 'read'), ...p('attendance', 'read'), ...p('certificate', 'read', 'create')] },
]
export const DEFAULT_ROLE = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.key, r])) as Record<string, RoleDef>

/** Who is asking: an actor with live permissions (loaded from the roles table), or bare role key(s) -> default roles. */
export type Subject = string | readonly string[] | { role: string; roles?: readonly string[]; perms?: readonly string[] }

function permSet(s: Subject): Set<string> {
  if (typeof s === 'object' && !Array.isArray(s) && 'role' in s) {
    if (s.perms) return new Set(s.perms)
    return permSet(s.roles ?? [s.role])
  }
  const keys = typeof s === 'string' ? [s] : (s as readonly string[])
  return new Set(keys.flatMap((k) => DEFAULT_ROLE[k]?.perms ?? []))
}

export function can(who: Subject, action: Action, resource: Resource): boolean {
  return permSet(who).has(`${resource}:${action}`)
}

export function assertCan(who: Subject, action: Action, resource: Resource): void {
  if (!can(who, action, resource)) throw new Error(`Forbidden: ${action} ${resource}`)
}

/** Permissions that manage people, money approvals or the system itself (as opposed to day-to-day work). */
export const isManagementPerm = (perm: string) => {
  const [res, act] = perm.split(':')
  return ['user', 'role', 'branch', 'setting'].includes(res) || ['approve', 'assign', 'clear', 'delete'].includes(act)
}

/**
 * No privilege escalation. A super admin may give any role. Anyone else (a branch head) may give a staff role only if
 * that role cannot itself create users, and every management permission in it is one they hold themselves.
 * Day-to-day permissions (e.g. marking attendance) do not count, so a branch head can still add trainers.
 */
export function mayGrant(granter: { isSuper: boolean; perms: readonly string[] }, role: { kind: string; permissions: readonly string[] }): boolean {
  if (granter.isSuper) return role.kind !== 'student'
  if (role.kind !== 'staff' || role.permissions.includes('user:create')) return false
  const own = new Set(granter.perms)
  return role.permissions.filter(isManagementPerm).every((p) => own.has(p))
}
