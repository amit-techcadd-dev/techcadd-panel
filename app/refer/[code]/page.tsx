import { ReferLeadForm } from '@/components/refer-lead-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Enquiry | techcadd', robots: { index: false } }

// A B2B partner's lead form (their link or QR code): anyone can send their name, phone and course; it reaches the B2B
// inbox under the partner. No sign-in.
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  return <ReferLeadForm code={(await params).code} />
}
