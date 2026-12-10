import { sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/withTenant'
import { peekRegNo } from '@/lib/numbering'
import { OLD_IMPORT_MAX_BYTES, runOldImport } from '@/modules/import/old-run'
import { AppError } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const ONLY_HEAD_OFFICE = 'Only head office can import the old system'

// Staff app → Old System Import (as app/(panel)/import-old, head office only): each branch with its registration number
// format, the next new number and how many old students are already in. The same read as the panel page.
export const GET = staffRoute('Old System Import', async ({ ctx: { actor, isSuper } }) => {
  if (!isSuper) throw new AppError(403, ONLY_HEAD_OFFICE, 'forbidden')
  const branches = await withTenant(actor, async (tx) => {
    const rows = (await tx.execute<{ id: string; code: string; name: string; reg_format: string | null; imported: number }>(sql`
      select b.id, b.code, b.name, b.reg_format, (select count(*)::int from registrations r where r.branch_id = b.id and r.legacy_data is not null) as imported
      from branches b order by b.name`)).rows
    return Promise.all(rows.map(async (r) => ({ id: r.id, code: r.code, name: r.name, regFormat: r.reg_format, imported: r.imported, next: r.reg_format ? await peekRegNo(tx, r.id, r.code) : null })))
  })
  return plain({ branches })
})

// Staff app → Old System Import → dry run or import: the old techcadd tables exported from phpMyAdmin as CSV, brought
// into one branch. Multipart: branchId, registrations (<branch>_registration.csv), fees (fee.csv), map (optional
// "course_type,department"), commit=1 to keep the data (else a dry run: everything happens and is rolled back, the report
// says what would happen). The same run as the panel's /api/import-old (modules/import/old-run.ts): old
// numbers kept, new admissions carry on after the highest, and a re-run skips what is already in, so it syncs.
export const POST = staffRoute('Old System Import', async ({ req, ctx: { actor, isSuper } }) => {
  if (!isSuper) throw new AppError(403, ONLY_HEAD_OFFICE, 'forbidden')
  if (Number(req.headers.get('content-length') ?? 0) > OLD_IMPORT_MAX_BYTES) throw new AppError(413, 'The files are too big (40 MB at most together)')
  const fd = await req.formData().catch(() => null)
  if (!fd) throw new AppError(400, 'Send the files as a form', 'bad_request')
  return plain(await runOldImport(actor, fd))
})
