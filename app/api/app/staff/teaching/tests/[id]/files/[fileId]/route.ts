import { deleteTestFileAction } from '@/app/actions'
import { unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage } from '../../../../_lib'

export const dynamic = 'force-dynamic'

// Takes a file off the test (deleteTestFileAction): students no longer see it.
export const DELETE = staffRoute<{ id: string; fileId: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, CLASS_PAGES)
  unwrap(await deleteTestFileAction(params.fileId))
})
