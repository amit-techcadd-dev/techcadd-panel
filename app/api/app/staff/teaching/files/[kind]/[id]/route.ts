import { withTenant } from '@/lib/db/withTenant'
import { getDocument } from '@/modules/documents/service'
import { noteFile, syllabusFile, testFile } from '@/modules/teaching/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, needPage } from '../../../_lib'

export const dynamic = 'force-dynamic'

// A teaching file, sent as it is: note (a note's file), test (a test's file), syllabus (a course's syllabus, by course
// id) or sheet (an answer sheet, a registration document). The database decides who sees each, as the panel's
// /api/notes, /api/test-files, /api/syllabus and /documents do: anything else is "not found".
export const GET = staffRoute<{ kind: string; id: string }>(null, async ({ ctx, params: { kind, id } }) => {
  needPage(ctx, CLASS_PAGES)
  const { actor } = ctx
  const f = await withTenant(actor, async (tx) => {
    if (kind === 'note') { const x = await noteFile(tx, id); return x && { data: x.data, mime: x.mime, fileName: x.file_name } }
    if (kind === 'test') { const x = await testFile(tx, id); return x && { data: x.data, mime: x.mime, fileName: x.file_name } }
    if (kind === 'syllabus') { const x = await syllabusFile(tx, id); return x && { data: x.data, mime: x.mime, fileName: x.file_name } }
    if (kind === 'sheet') { const x = await getDocument(tx, actor, id); return x && { data: x.data, mime: x.mime, fileName: x.fileName } }
    return null
  }).catch(() => null)
  if (!f) throw new AppError(404, 'File not found', 'not_found')
  return fileResponse(f)
})
