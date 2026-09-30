// SSOT for "who may do what" (insti.md §5). Every server action calls can(); the UI only hides.
import type { Role } from '../db/schema'

export const RESOURCES = [
  'branch', 'user', 'catalog', 'setting',
  'call', 'enquiry', 'registration', 'fee', 'receipt',
  'batch', 'attendance', 'assessment', 'certificate', 'report', 'audit',
] as const
export type Resource = (typeof RESOURCES)[number]
export type Action = 'read' | 'create' | 'update' | 'approve' | 'delete'

const ALL: Action[] = ['read', 'create', 'update', 'approve', 'delete']
const RW: Action[] = ['read', 'create', 'update']
const R: Action[] = ['read']

type Grants = Partial<Record<Resource, Action[]>>

export const GRANTS: Record<Role, Grants> = {
  super_admin: Object.fromEntries(RESOURCES.map((r) => [r, ALL])) as Grants,
  branch_manager: {
    user: RW, catalog: R, setting: R, call: RW, enquiry: [...RW, 'approve'],
    registration: [...RW, 'approve'], fee: [...R, 'approve'], receipt: R, batch: RW,
    attendance: R, assessment: R, certificate: ['read', 'create', 'approve'], report: R, audit: R,
  },
  counselor: { catalog: R, call: RW, enquiry: RW, registration: RW, batch: R, attendance: R, certificate: ['read', 'create'] },
  front_desk: { catalog: R, call: RW, enquiry: RW },
  accountant: { catalog: R, registration: R, fee: RW, receipt: R, report: R },
  trainer: { catalog: R, registration: R, batch: R, attendance: RW, assessment: RW, certificate: R },
  student: { fee: R, receipt: R, attendance: R, certificate: ['read', 'create'] },
}

export function can(roles: Role | Role[], action: Action, resource: Resource): boolean {
  return (Array.isArray(roles) ? roles : [roles]).some((r) => GRANTS[r]?.[resource]?.includes(action))
}

export function assertCan(roles: Role | Role[], action: Action, resource: Resource): void {
  if (!can(roles, action, resource)) throw new Error(`Forbidden: ${action} ${resource}`)
}
