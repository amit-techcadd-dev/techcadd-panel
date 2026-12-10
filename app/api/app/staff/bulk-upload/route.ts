import { revalidatePath } from 'next/cache'
import { withTenant } from '@/lib/db/withTenant'
import { KINDS, MAX_FOLLOW_UPS, type Field, type Kind } from '@/lib/import/bulk-spec'
import { MAX_UPLOAD_ROWS, readSheet } from '@/lib/import/workbook'
import { listBranches } from '@/modules/branches/service'
import { uploadKinds, uploadRows } from '@/modules/import/bulk'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const MAX_BYTES = 8 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const field = (f: Field) => ({ key: f.key, label: f.label, required: !!f.required, group: f.group, hint: f.hint })

// Staff app → Bulk Upload (as app/(panel)/bulk-upload): what this person may upload (their "Bulk upload" ticks and what
// adding one by hand takes), each with its columns (grouped, required ones marked), its follow-up columns and how it
// finds rows already there; the branches (head office picks the branch to upload into); follow-up rights.
export const GET = staffRoute('Bulk Upload', async ({ ctx: { actor, ok, isSuper } }) => {
  const branches = isSuper ? await withTenant(actor, (tx) => listBranches(tx)) : []
  return plain({
    kinds: uploadKinds(actor).map((k) => {
      const d = KINDS[k]
      return { key: k, label: d.label, about: d.about, dedupe: d.dedupe, anyBranch: !!d.anyBranch, fields: d.fields.map(field), followUps: d.followUps?.map(field) ?? null }
    }),
    isSuper, branches: branches.map((b) => ({ id: b.id, name: b.name })), actingBranchId: actor.branchId,
    canFollowUp: { calls: ok('followup', 'call'), leads: ok('followup', 'enquiry') },
    maxFollowUps: MAX_FOLLOW_UPS, maxBytes: MAX_BYTES, maxRows: MAX_UPLOAD_ROWS,
  })
})

// Staff app → Bulk Upload → check or upload a filled sheet. Multipart: kind, file (.xlsx or .csv, 8 MB at most),
// check=1 to only check (every row tried, nothing saved), branch=<id> (head office, unless the kind's rows name their own
// branch). The same steps as the panel's /api/bulk/upload: readSheet, then uploadRows under the database rules of that
// branch, so every row passes the same checks as the screens. Returns the report (rows read, added, already there,
// problems by line, unknown columns, follow-ups saved).
export const POST = staffRoute('Bulk Upload', async ({ req, ctx: { actor: me, isSuper } }) => {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 64 * 1024) throw new AppError(413, 'The file must be 8 MB or smaller')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the file as a form', 'bad_request')
  const kind = String(fd.get('kind') ?? '') as Kind
  if (!Object.hasOwn(KINDS, kind)) throw new AppError(400, 'Choose what to upload')
  const file = fd.get('file')
  if (!(file instanceof File) || !file.size) throw new AppError(400, 'Choose the filled-in file')
  if (file.size > MAX_BYTES) throw new AppError(413, 'The file must be 8 MB or smaller')
  const branch = String(fd.get('branch') ?? '')
  if (isSuper && !UUID.test(branch) && !KINDS[kind].anyBranch) throw new AppError(400, 'Pick the branch to upload into')
  const actor = isSuper ? { ...me, branchId: UUID.test(branch) ? branch : null } : me
  const sheet = readSheet(Buffer.from(await file.arrayBuffer()))
  if (sheet.length < 2) throw new AppError(400, 'The file has no rows under the headers')
  const check = fd.get('check') === '1'
  const report = await withTenant(actor, (tx) => uploadRows(tx, actor, kind, sheet, check))
  if (!check && report.created) revalidatePath('/', 'layout')
  return plain(report)
})
