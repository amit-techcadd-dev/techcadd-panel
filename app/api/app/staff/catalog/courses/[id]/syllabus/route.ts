import { removeSyllabusFileAction, saveSyllabusAction, syllabusAction } from '@/app/actions'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Courses → a course's syllabus (as the panel's syllabus window): its modules and topics in teaching order,
// the syllabus file, and a change waiting for head office (with who sent it) — syllabusAction.
export const GET = staffRoute<{ id: string }>('Courses', async ({ params }) => plain(unwrap(await syllabusAction(params.id))))

// Staff app → Courses → save the syllabus: { topics: [{ id, module, title }] } in order (saveSyllabusAction). Head
// office's list goes live for every branch at once; anyone else's is sent for head office to approve ({ pending }).
export const POST = staffRoute<{ id: string }>('Courses', async ({ req, params }) => {
  const b = await body(req)
  const list = Array.isArray(b.topics) ? b.topics : []
  const topics = list.flatMap((t) => {
    if (!t || typeof t !== 'object') return []
    const x = t as Record<string, unknown>
    const title = typeof x.title === 'string' ? x.title.trim() : ''
    if (!title) return []
    return [{ id: typeof x.id === 'string' && x.id ? x.id : null, module: typeof x.module === 'string' && x.module.trim() ? x.module.trim() : null, title, details: null }]
  })
  return unwrap(await saveSyllabusAction(params.id, topics))
})

// Staff app → Courses → remove the syllabus file (removeSyllabusFileAction): the topics stay.
export const DELETE = staffRoute<{ id: string }>('Courses', async ({ params }) => unwrap(await removeSyllabusFileAction(params.id)) ?? null)
