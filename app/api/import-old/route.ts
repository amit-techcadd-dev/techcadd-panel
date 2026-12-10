import { getActor } from '@/lib/auth/current'
import { userMessage } from '@/lib/errors'
import { OLD_IMPORT_MAX_BYTES, runOldImport } from '@/modules/import/old-run'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// Old System Import (head office): the old techcadd tables exported from phpMyAdmin as CSV, brought into one branch.
// multipart: branchId, registrations (<branch>_registration.csv), fees (fee.csv), map (optional "course_type,department"),
// commit=1 to keep the data (else a dry run: everything happens and is rolled back, the report says what would happen).
// The same engine as `pnpm import:legacy` (modules/import/oldsystem.ts): old numbers kept, new admissions carry on after
// the highest, and a re-run skips what is already in, so it can be run again to sync while the old system is in use.
// The run itself is modules/import/old-run.ts, shared with the staff app's /api/app/staff/import-old.
export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || new URL(origin).host !== host) return Response.json({ ok: false, error: 'Bad origin' }, { status: 403 })
  const { actor } = await getActor()
  if (actor.role !== 'super_admin') return Response.json({ ok: false, error: 'Only head office can import the old system' }, { status: 403 })
  if (Number(req.headers.get('content-length') ?? Infinity) > OLD_IMPORT_MAX_BYTES) return Response.json({ ok: false, error: 'The files are too big (40 MB at most together)' }, { status: 413 })
  try {
    const { commit, reports } = await runOldImport(actor, await req.formData())
    return Response.json({ ok: true, commit, reports })
  } catch (e) {
    return Response.json({ ok: false, error: userMessage(e, 'The import could not run') }, { status: 400 })
  }
}
