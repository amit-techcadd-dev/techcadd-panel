import { decideSyllabusChangeAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Courses → a syllabus change waiting for approval: head office approves it (live for every branch) or
// turns it down with a note the author sees; its author may withdraw it (decideSyllabusChangeAction).
// { changeId, approve: boolean, note }.
export const POST = staffRoute<{ id: string }>('Courses', async ({ req }) => {
  const b = await body(req)
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null
  return unwrap(await decideSyllabusChangeAction(typeof b.changeId === 'string' ? b.changeId : '', b.approve === true, note)) ?? null
})
