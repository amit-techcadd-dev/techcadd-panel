import { notFound } from 'next/navigation'
import { CertificateSheet } from '@/components/certificate-sheet'
import { appOrigin, qrSvg } from '@/lib/app-url'
import { verifyCertificate } from '@/modules/certificates/service'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Certificate | Techcadd' }

export default async function CertificatePage({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params
  const v = await verifyCertificate(hash.toLowerCase())
  if (!v.found) notFound()
  const verifyUrl = `${await appOrigin()}/verify/${hash}`
  return <CertificateSheet v={v} hash={hash} qr={await qrSvg(verifyUrl)} verifyUrl={verifyUrl} />
}
