import { appOrigin } from '@/lib/app-url'
import { can } from '@/lib/auth/permissions'
import { withTenant } from '@/lib/db/withTenant'
import { receiptPdf } from '@/lib/pdf'
import { getDocument } from '@/modules/documents/service'
import { getReceipt, paperSlipFile } from '@/modules/fees/service'
import { AppError, appRoute, fileResponse } from '@/modules/portal/app-api'
import { noteFile, syllabusFile, testFile } from '@/modules/teaching/service'

export const dynamic = 'force-dynamic'

const NOT_FOUND = () => new AppError(404, 'Not found', 'not_found')

// The student's files, by kind (the database shows a student only their own, so anything else is "not found"):
//   document/<id>      their photo, Aadhaar card, graded answer sheets (ids from /me and /courses)
//   note/<id>          a note's file (/notes)
//   test-file/<id>     a test's question paper or answer key (/courses → tests → files)
//   syllabus/<courseId> the course syllabus (/courses → courseId, when syllabusFile is true)
//   receipt/<receiptNo> the receipt PDF (or the scanned paper slip) (/fees → receipts)
export const GET = appRoute<{ kind: string; id: string }>(async ({ ctx: { actor }, params: { kind, id } }) => {
  if (kind === 'document') {
    const d = await withTenant(actor, (tx) => getDocument(tx, actor, id)).catch(() => null)
    if (!d) throw NOT_FOUND()
    return fileResponse({ data: d.data, mime: d.mime, fileName: d.fileName }, d.mime === 'application/pdf')
  }
  if (kind === 'note' || kind === 'test-file' || kind === 'syllabus') {
    const read = kind === 'note' ? noteFile : kind === 'test-file' ? testFile : syllabusFile
    const f = await withTenant(actor, (tx) => read(tx, id)).catch(() => null)
    if (!f) throw NOT_FOUND()
    return fileResponse({ data: f.data, mime: f.mime, fileName: f.file_name }, f.mime === 'application/pdf')
  }
  if (kind === 'receipt') {
    if (!can(actor, 'print', 'receipt')) throw new AppError(403, 'Downloading receipts is turned off. Ask the office.')
    const receiptNo = decodeURIComponent(id)
    const out = await withTenant(actor, async (tx) => {
      const r = await getReceipt(tx, actor, receiptNo)
      // a paper slip has no generated receipt: the scanned slip itself is what is downloaded
      return { r, slip: r.paperSlip && r.slips[0] ? await paperSlipFile(tx, actor, receiptNo, r.slips[0].id) : null }
    }).catch(() => null)
    if (!out || (out.r.paperSlip && !out.slip)) throw NOT_FOUND()
    if (out.slip) return fileResponse({ data: out.slip.data, mime: out.slip.mime, fileName: out.slip.fileName })
    const pdf = await receiptPdf(out.r, `${await appOrigin()}/verify/receipt/${out.r.token}`)
    return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `${out.r.receiptNo}.pdf` })
  }
  throw NOT_FOUND()
})
