import { JoinForm } from '@/components/join-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Registration | techcadd', robots: { index: false } }

// A one-time registration link the institute sent: the student fills in their details. No sign-in.
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <JoinForm token={(await params).token} />
}
