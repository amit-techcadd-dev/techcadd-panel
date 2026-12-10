import { appOrigin } from '@/lib/app-url'
import { courseCertOps } from '@/lib/cert-course'
import { projectCertOps } from '@/lib/cert-project'
import { courseCertInput, projectCertInput } from '@/lib/cert-course-input'
import { withTenant } from '@/lib/db/withTenant'
import { certificatePdf } from '@/lib/pdf'
import { certificateToPrint, recordPrint, type PrintKind } from '@/modules/certificates/printing'
import { verifyCertificate } from '@/modules/certificates/service'
import { AppError, fileResponse } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Print Certificates → Download: the certificate's PDF to print, exactly as the panel's
// /print-certificates/<id>/pdf gives it (?kind=project: the project certificate). printing:update required; RLS keeps
// it to the branch. The download itself marks it printed: once the PDF is drawn the print is recorded (when, by whom);
// a PDF that fails to draw marks nothing.
export const GET = staffRoute<{ id: string }>('Print Certificates', async ({ ctx: { actor }, params, url }) => {
  const kind: PrintKind = url.searchParams.get('kind') === 'project' ? 'project' : 'course'
  const c = await withTenant(actor, (tx) => certificateToPrint(tx, actor, params.id, kind)).catch((e: unknown) => {
    if (/^Forbidden/.test(e instanceof Error ? e.message : '')) throw new AppError(403, 'Your role does not download certificates to print.', 'forbidden')
    throw new AppError(404, e instanceof Error ? e.message : 'Certificate not found', 'not_found')
  })
  const v = await verifyCertificate(c.hash)
  if (!v.found || v.revoked) throw new AppError(404, 'This certificate is no longer valid.', 'not_found')
  const verifyUrl = `${await appOrigin()}/verify/${c.hash}`
  const pdf = await certificatePdf(v, c.hash, verifyUrl, kind, kind === 'course' ? courseCertOps(courseCertInput(v, verifyUrl)) : projectCertOps(projectCertInput(v)))
  await withTenant(actor, (tx) => recordPrint(tx, actor, params.id, kind))
  return fileResponse({ data: pdf, mime: 'application/pdf', fileName: `${v.certNo}${kind === 'project' ? '-project' : ''}.pdf` })
})
