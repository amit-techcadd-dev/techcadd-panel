import { withTenant } from '@/lib/db/withTenant'
import { appRoute } from '@/modules/portal/app-api'
import { listNotes } from '@/modules/teaching/service'

export const dynamic = 'force-dynamic'

// Notes the trainers shared with this student's batches. A note's file: /api/app/files/note/<id>.
export const GET = appRoute(async ({ ctx: { actor } }) => withTenant(actor, (tx) => listNotes(tx, actor)))
