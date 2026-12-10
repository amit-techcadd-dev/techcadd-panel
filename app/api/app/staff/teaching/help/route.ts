import { withTenant } from '@/lib/db/withTenant'
import { HELP_KINDS, listHelp } from '@/modules/teaching/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Project Help (as app/(panel)/project-help): students' requests from every branch, the ones this trainer offered on,
// and the ones they were chosen for (with the student's e-mail).
export const GET = staffRoute('Project Help', async ({ ctx: { actor, ok } }) => {
  const rows = await withTenant(actor, (tx) => listHelp(tx, actor))
  return plain({ rows, kinds: Object.fromEntries(HELP_KINDS.map((k) => [k.key, k.label])), canDelete: ok('delete', 'helpdesk') })
})
