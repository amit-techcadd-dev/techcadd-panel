import { revalidatePath } from 'next/cache'
import { listNotesAction } from '@/app/actions'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { createNote, updateNote } from '@/modules/teaching/service'
import { AppError, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, formFile, needPage } from '../_lib'

export const dynamic = 'force-dynamic'

// Notes: every note this person sees (their batches', their own, and those shared with all trainers), as My Classes →
// Notes lists them (the app filters them: this batch / shared by others / mine).
export const GET = staffRoute(null, async ({ ctx }) => {
  needPage(ctx, CLASS_PAGES)
  return plain(unwrap(await listNotesAction(null)))
})

// Share a note, or (noteId) change one: multipart batchId?, title, body?, url?, shareStudents ('1'), shareTrainers
// ('1'), file? (PDF or picture, 10 MB). As the panel's /api/teaching (what=note).
export const POST = staffRoute(null, async ({ ctx, req }) => {
  needPage(ctx, CLASS_PAGES)
  const blocked = await branchEmailBlock(ctx.actor)
  if (blocked) throw new AppError(409, blocked)
  const { fd, file } = await formFile(req)
  const t = (k: string) => { const v = fd.get(k); return typeof v === 'string' && v.trim() !== '' ? v.trim() : null }
  const input = { batchId: t('batchId'), title: t('title') ?? '', body: t('body'), url: t('url'), shareStudents: t('shareStudents') === '1', shareTrainers: t('shareTrainers') === '1' }
  if (!input.batchId && !input.shareTrainers) throw new AppError(400, 'Without a batch, notes can only be shared with trainers')
  const noteId = t('noteId')
  const { actor } = ctx
  const data = await withTenant<unknown>(actor, (tx) => (noteId ? updateNote(tx, actor, noteId, input, file) : createNote(tx, actor, input, file)))
  revalidatePath('/', 'layout')
  return plain(data ?? null)
})
