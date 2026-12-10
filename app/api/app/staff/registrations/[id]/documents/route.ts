import { revalidatePath } from 'next/cache'
import { branchEmailBlock } from '@/lib/config/store'
import { withTenant } from '@/lib/db/withTenant'
import { AadhaarCheckError, listDocuments, MAX_DOC_BYTES, uploadDocument } from '@/modules/documents/service'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute, type StaffCtx } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

const page = (ctx: StaffCtx) => {
  if (!ctx.modules.includes('Registration') && !ctx.modules.includes('Students')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
}

// Staff app → a student's documents (Documents → See), as the panel's Documents window lists them.
export const GET = staffRoute<{ id: string }>(null, async ({ ctx, params }) => {
  page(ctx)
  if (!ctx.ok('read', 'document')) return plain({ rows: [], can: { read: false, upload: ctx.ok('create', 'document') } })
  const rows = await withTenant(ctx.actor, (tx) => listDocuments(tx, ctx.actor, params.id))
  return plain({ rows, can: { read: true, upload: ctx.ok('create', 'document'), idproof: ctx.ok('idproof', 'document') } })
})

// Upload one document (the panel's /api/documents for the app's token): multipart: kind
// (photo | id_proof | marksheet | other), file, accept=1 (keep an Aadhaar card that did not match, with "See ID proofs").
// The same service, so Documents → Upload, the file checks and the Aadhaar check apply.
export const POST = staffRoute<{ id: string }>(null, async ({ req, ctx, params }) => {
  page(ctx)
  const blocked = await branchEmailBlock(ctx.actor)
  if (blocked) throw new AppError(409, blocked, 'branch_email')
  const len = Number(req.headers.get('content-length') ?? 0)
  if (len > MAX_DOC_BYTES + 64 * 1024) throw new AppError(413, 'Files must be 5 MB or smaller')
  const fd = await req.formData().catch(() => null)
  const file = fd?.get('file')
  if (!fd || !(file instanceof File) || !file.size) throw new AppError(400, 'Choose a file', 'bad_request')
  const bytes = Buffer.from(await file.arrayBuffer())
  try {
    const doc = await withTenant(ctx.actor, (tx) => uploadDocument(tx, ctx.actor, { registrationId: params.id, kind: String(fd.get('kind') ?? ''), fileName: file.name, bytes, accept: fd.get('accept') === '1' }))
    revalidatePath('/', 'layout')
    return { id: doc.id }
  } catch (e) {
    // an Aadhaar card that did not pass: what was found (the app shows it), and whether this person may keep it anyway
    if (e instanceof AadhaarCheckError) throw new AppError(422, `${e.message}${e.canAccept ? ' You may keep it anyway if you checked it yourself.' : ''}`, e.canAccept ? 'aadhaar_can_accept' : 'aadhaar_mismatch')
    const zod = (e as { issues?: { message: string }[] }).issues
    if (zod) throw new AppError(400, 'Invalid upload details', 'bad_request')
    throw e
  }
})
