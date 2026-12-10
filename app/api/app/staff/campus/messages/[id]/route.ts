import { replyMessageAction } from '@/app/campus-actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Feedback & messages → Answer a college's message: { reply } (replyMessageAction: shown in their portal
// and e-mailed).
export const POST = staffRoute<{ id: string }>('Campus Connect', async ({ req, params }) => {
  const b = await body(req)
  unwrap(await replyMessageAction(params.id, typeof b.reply === 'string' ? b.reply : ''))
  return null
})
