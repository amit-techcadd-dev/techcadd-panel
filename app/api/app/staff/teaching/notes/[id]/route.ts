import { deleteNoteAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage } from '../../_lib'

export const dynamic = 'force-dynamic'

// The author takes their note away (deleteNoteAction).
export const DELETE = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, CLASS_PAGES)
  unwrap(await deleteNoteAction(params.id))
})
