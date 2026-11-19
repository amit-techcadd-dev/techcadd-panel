import { getActor } from '@/lib/auth/current'
import { syllabusSampleCsv, syllabusSampleXlsx } from '@/lib/import/syllabus'

export const dynamic = 'force-dynamic'

// The sample sheet for the syllabus editor's "Fill from a file": ?format=xlsx (default) or csv. Signed-in staff only.
export async function GET(req: Request) {
  await getActor()
  const csv = new URL(req.url).searchParams.get('format') === 'csv'
  const body = csv ? syllabusSampleCsv() : syllabusSampleXlsx()
  return new Response(new Uint8Array(body), {
    headers: {
      'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="syllabus-sample.${csv ? 'csv' : 'xlsx'}"`, 'Cache-Control': 'private, no-store',
    },
  })
}
