import { getActor } from '@/lib/auth/current'
import { appOrigin } from '@/lib/app-url'
import { courseCertOps } from '@/lib/cert-course'
import { projectCertOps } from '@/lib/cert-project'
import { courseCertInput, projectCertInput } from '@/lib/cert-course-input'
import { withTenant } from '@/lib/db/withTenant'
import { certificatePdf } from '@/lib/pdf'
import { certificateToPrint, recordPrint, type PrintKind } from '@/modules/certificates/printing'
import { verifyCertificate } from '@/modules/certificates/service'

export const dynamic = 'force-dynamic'

// Print Certificates: the certificate's PDF to print (?kind=project: the project certificate). Login and printing:update
// required; RLS keeps it to the branch. The download itself marks the certificate printed: once the PDF is drawn, the
// print is recorded (a PDF that fails to draw marks nothing).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const kind: PrintKind = new URL(req.url).searchParams.get('kind') === 'project' ? 'project' : 'course'
  const { actor } = await getActor()
  let c: Awaited<ReturnType<typeof certificateToPrint>>
  try { c = await withTenant(actor, (tx) => certificateToPrint(tx, actor, id, kind)) }
  catch (e) { return new Response(e instanceof Error ? e.message : 'Not found', { status: /^Error: Forbidden/.test(String(e)) ? 403 : 404 }) }
  const v = await verifyCertificate(c.hash)
  if (!v.found || v.revoked) return new Response('Not found', { status: 404 })
  const verifyUrl = `${await appOrigin()}/verify/${c.hash}`
  const pdf = await certificatePdf(v, c.hash, verifyUrl, kind, kind === 'course' ? courseCertOps(courseCertInput(v, verifyUrl)) : projectCertOps(projectCertInput(v)))
  await withTenant(actor, (tx) => recordPrint(tx, actor, id, kind))
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${v.certNo}${kind === 'project' ? '-project' : ''}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
