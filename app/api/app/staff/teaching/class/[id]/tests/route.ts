import { createTestAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage, text } from '../../../_lib'

export const dynamic = 'force-dynamic'

// A new test of the batch: { title, date, maxScore } (createTestAction). Returns { id }.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  return plain(unwrap(await createTestAction(params.id, { title: text(b.title), date: text(b.date), maxScore: Number(b.maxScore) })))
})
