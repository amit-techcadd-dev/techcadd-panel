import { withTenant } from '@/lib/db/withTenant'
import { letterPdf } from '@/lib/letter-pdf'
import { longDate } from '@/lib/letters/render'
import { letterFor } from '@/modules/letters/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → an internship letter's PDF (kind: internship_offer | internship_completion), as the panel's
// /letters/<id>/<kind>/pdf gives it to staff: the issued text, or a draft while it is not issued.
export const GET = staffRoute<{ id: string; kind: string }>(null, async ({ ctx: { actor, modules }, params }) => {
  if (!modules.includes('Internship Requests') && !modules.includes('Internship Complete')) throw new AppError(403, 'Your role does not open this page.', 'forbidden')
  const l = await withTenant(actor, (tx) => letterFor(tx, actor, params.id, params.kind)).catch(() => null)
  if (!l) throw new AppError(404, 'This letter was not found.', 'not_found')
  const what = l.kind === 'internship_offer' ? 'Selection letter' : 'Completion letter'
  const pdf = await letterPdf({
    text: l.text, refNo: l.refNo, date: longDate((l.issuedAt ?? new Date().toISOString()).slice(0, 10)), draft: l.draft, cancelled: l.cancelled,
    letterhead: l.art.letterhead, sign: l.art.stamp, company: { name: l.art.name, legalName: l.art.legalName, contact: l.art.contact },
    title: `${what} ${l.refNo} - ${l.name}`,
  })
  const file = `${what} ${l.refNo} ${l.name}`.replace(/[^\w .-]+/g, '-').replace(/\s+/g, '-').slice(0, 120)
  return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `${file}.pdf` })
})
