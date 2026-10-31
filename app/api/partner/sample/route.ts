import { sql } from 'drizzle-orm'
import { getActor } from '@/lib/auth/current'
import { withSystem } from '@/lib/db/withTenant'
import { sampleCsv, sampleXlsx } from '@/lib/import/workbook'
import { PARTNER_COLUMNS } from '@/lib/import/partner-leads'

export const dynamic = 'force-dynamic'

// The partner's sample sheet for uploading leads (?format=xlsx|csv): the same columns as the "Add lead" form.
export async function GET(req: Request) {
  const { session } = await getActor()
  if (session.role !== 'b2b_partner') return new Response('Not allowed', { status: 403 })
  const courses = (await withSystem((tx) => tx.execute<{ title: string }>(sql`select title from courses where is_active and status = 'approved' order by title`))).rows.map((r) => r.title)
  const book = {
    title: 'Leads — upload',
    columns: PARTNER_COLUMNS.map((c) => ({ label: c.label, required: c.required, list: c.key === 'course' ? 'Courses' : undefined, hint: c.hint, example: c.example })),
    lists: { Courses: courses },
    notes: [
      'One row per person, from row 2 on the sheet “Data”. Red headers (*) are required. The grey row starting with “e.g.” is never uploaded.',
      'Phone numbers with 10 digits. A phone number you already sent is skipped, so the same file can be uploaded again.',
      'Your leads go to the institute, which sends each to the right branch and follows it up; you see every step in your portal.',
    ],
  }
  const csv = new URL(req.url).searchParams.get('format') === 'csv'
  return new Response(new Uint8Array(csv ? sampleCsv(book) : sampleXlsx(book)), {
    headers: {
      'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="leads-sample.${csv ? 'csv' : 'xlsx'}"`, 'Cache-Control': 'private, no-store',
    },
  })
}
