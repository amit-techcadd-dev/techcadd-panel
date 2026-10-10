import { appOrigin } from '@/lib/app-url'
import { certificatePdf } from '@/lib/pdf'
import { verifyCertificate } from '@/modules/certificates/service'

export const dynamic = 'force-dynamic'

// Public, like the certificate page: whoever holds the verification link may download the PDF.
export async function GET(req: Request, { params }: { params: Promise<{ hash: string }> }) {
  const hash = (await params).hash.toLowerCase()
  const v = await verifyCertificate(hash)
  if (!v.found) return new Response('Not found', { status: 404 })
  // ?kind=project: the project certificate, for a registration that includes one
  const kind = new URL(req.url).searchParams.get('kind') === 'project' && v.projectCertificate ? 'project' : 'course'
  const pdf = await certificatePdf(v, hash, `${await appOrigin()}/verify/${hash}`, kind)
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${v.certNo}${kind === 'project' ? '-project' : ''}.pdf"`,
      'Cache-Control': 'no-store',
    },
  })
}
