import { revalidatePath } from 'next/cache'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { addTestFile } from '@/modules/teaching/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, formFile, needPage } from '../../../_lib'

export const dynamic = 'force-dynamic'

// A file for the test (question paper, answer key…: PDF or picture, 10 MB), multipart `file`, as the panel's
// /api/teaching (what=testfile) adds it.
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const blocked = await branchEmailBlock(ctx.actor)
  if (blocked) throw new AppError(409, blocked)
  const { file } = await formFile(req)
  if (!file) throw new AppError(400, 'Choose the file', 'bad_request')
  const data = await withTenant<unknown>(ctx.actor, (tx) => addTestFile(tx, ctx.actor, params.id, file))
  revalidatePath('/', 'layout')
  return plain(data)
})
