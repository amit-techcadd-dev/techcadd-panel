// Staff app → Teaching (My Classes, Class Management, Batches, Trainers, Class Ratings, Master Classes, Project Help,
// Requests from Trainers): small helpers shared by the routes in this folder. The routes run the panel's own server
// actions and services, so every check the web pages get (ticks, branch, the batch's own trainer) applies here too.
import 'server-only'
import { AppError } from '@/modules/portal/app-api'
import type { StaffCtx } from '@/modules/portal/staff-app-api'
import type { ModuleKey } from '@/lib/panel/modules'

/** My Classes and Class Management use the same tools (the services decide which batches each person may touch). */
export const CLASS_PAGES: ModuleKey[] = ['My Classes', 'Class Management']

/** One of these pages must be open to this person (staffRoute takes one page; these tools serve several). */
export function needPage(ctx: StaffCtx, pages: ModuleKey[]) {
  if (!pages.some((p) => ctx.modules.includes(p))) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
}

export const text = (v: unknown) => (typeof v === 'string' ? v : '')
export const textOrNull = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)
export const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : [])
export const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** A file sent as multipart `file` (10 MB at most, as the panel's /api/teaching), or null. */
export async function formFile(req: Request) {
  if (Number(req.headers.get('content-length') ?? 0) > 11 * 1024 * 1024) throw new AppError(413, 'Files must be 10 MB or smaller')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the form as multipart', 'bad_request')
  const f = fd.get('file')
  const file = f instanceof File && f.size > 0 ? { fileName: f.name, bytes: Buffer.from(await f.arrayBuffer()) } : null
  return { fd, file }
}
