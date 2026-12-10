import { deleteTestAction, saveTestMarksAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage, text } from '../../_lib'

export const dynamic = 'force-dynamic'

// The marks of a test: { rows: [{ registrationId, score (null: not marked) }] } (saveTestMarksAction).
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 500).map((r: Record<string, unknown>) => ({
    registrationId: text(r?.registrationId), score: r?.score == null || r.score === '' ? null : Number(r.score),
  }))
  return plain(unwrap(await saveTestMarksAction(params.id, rows)) ?? null)
})

// The test and its marks go (deleteTestAction).
export const DELETE = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  needPage(ctx, CLASS_PAGES)
  unwrap(await deleteTestAction(params.id))
})
