import { appOrigin } from '@/lib/app-url'
import { SAMPLE_VALUES } from '@/lib/cert-design'
import { designOps } from '@/lib/cert-design-ops'
import { withTenant } from '@/lib/db/withTenant'
import { layoutPdf } from '@/lib/pdf'
import { getDesign } from '@/modules/events/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Designs → Preview: the saved design with sample details, as the panel's
// /certificate-designs/<id>/preview shows it, drawn as the PDF a participant's certificate is (the same ops).
export const GET = staffRoute<{ id: string }>('Certificate Designs', async ({ ctx: { actor }, params }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw new AppError(404, 'This design was not found.', 'not_found')
  const d = await withTenant(actor, (tx) => getDesign(tx, actor, params.id))
  if (!d) throw new AppError(404, 'This design was not found.', 'not_found')
  const pdf = await layoutPdf(`Preview: ${d.name}`, designOps(d.design, SAMPLE_VALUES, `${await appOrigin()}/e/c/sample`), d.design.page === 'portrait')
  const file = `${d.name} preview`.replace(/[^\w .-]+/g, '-').replace(/\s+/g, '-').slice(0, 120)
  return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `${file}.pdf` }, false)
})
