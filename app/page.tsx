import ErpShell, { type ShellUser } from '@/components/erp-shell'
import { requireSession } from '@/lib/auth/current'

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin', branch_manager: 'Branch Manager', counselor: 'Counselor', front_desk: 'Front Desk',
  accountant: 'Accountant', trainer: 'Trainer', student: 'Student',
}
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

export default async function Page() {
  const s = await requireSession()
  const user: ShellUser = {
    name: s.name,
    initials: initials(s.name),
    roleLabel: ROLE_LABEL[s.role] ?? s.role,
    branchName: s.branchName ?? 'All branches',
    branchInitials: initials(s.branchName ?? 'All'),
    branchSub: s.branchId ? 'Branch' : 'Head office',
  }
  return <ErpShell user={user} />
}
