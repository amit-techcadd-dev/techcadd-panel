import { revalidatePath } from 'next/cache'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { uploadAnswerSheet } from '@/modules/teaching/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { CLASS_PAGES, formFile, needPage } from '../../../_lib'

export const dynamic = 'force-dynamic'

// A student's answer sheet for the test (a photo or PDF): multipart registrationId + file (what=sheet of /api/teaching).
export const POST = staffRoute<{ id: string }>(null, async ({ ctx, req, params }) => {
  needPage(ctx, CLASS_PAGES)
  const blocked = await branchEmailBlock(ctx.actor)
  if (blocked) throw new AppError(409, blocked)
  const { fd, file } = await formFile(req)
  if (!file) throw new AppError(400, 'Choose the photo of the answer sheet', 'bad_request')
  const rid = fd.get('registrationId')
  const data = await withTenant(ctx.actor, (tx) => uploadAnswerSheet(tx, ctx.actor, params.id, typeof rid === 'string' ? rid : '', file))
  revalidatePath('/', 'layout')
  return plain(data ?? null)
})
