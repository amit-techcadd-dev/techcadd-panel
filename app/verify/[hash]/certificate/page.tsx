import { notFound } from 'next/navigation'
import { CertificateSheet } from '@/components/certificate-sheet'
import { appOrigin, qrSvg } from '@/lib/app-url'
import { verifyCertificate } from '@/modules/certificates/service'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Certificate | Techcadd' }

// The course completion certificate; with ?kind=project the project certificate (only when the registration includes one).
export default async function CertificatePage({ params, searchParams }: { params: Promise<{ hash: string }>; searchParams: Promise<{ kind?: string }> }) {
  const { hash } = await params
  const v = await verifyCertificate(hash.toLowerCase())
  if (!v.found) notFound()
  const kind = (await searchParams).kind === 'project' && v.projectCertificate ? 'project' : 'course'
  const verifyUrl = `${await appOrigin()}/verify/${hash}`
  return <CertificateSheet v={v} hash={hash} kind={kind} qr={await qrSvg(verifyUrl)} verifyUrl={verifyUrl} />
}
