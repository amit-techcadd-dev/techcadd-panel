import { approveCapstoneAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage, text } from '../../_lib'

export const dynamic = 'force-dynamic'

// Approves a student's capstone project with its title and tools as checked (and perhaps corrected): { title, tools }.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const b = await body(req)
  unwrap(await approveCapstoneAction(params.id, { title: text(b.title), tools: text(b.tools) }))
})
