import { JoinForm } from '@/components/join-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Registration | techcadd', robots: { index: false } }

// A B2B partner's registration form (their link or QR code): the student fills in the whole registration form and the
// course; it reaches the B2B inbox under the partner, and counts for them once registered. No sign-in.
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  return <JoinForm token={(await params).code} partner />
}
