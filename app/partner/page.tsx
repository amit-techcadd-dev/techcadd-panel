import { redirect } from 'next/navigation'
import { ForcedChangeScreen } from '@/components/change-password'
import { PartnerPortal } from '@/components/partner-portal'
import { getActor } from '@/lib/auth/current'
import { partnerPortal } from '@/modules/b2b/service'
import { logoutAction } from '@/app/login/actions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Partner portal | techcadd' }

// The B2B partner's portal: their leads (add, upload, follow), their students and fees, their income and payouts.
// Only the signed-in partner's own rows (modules/b2b/service.ts, partnerPortal).
export default async function Page() {
  const { session, mustChange } = await getActor({ allowMustChange: true })
  if (session.role !== 'b2b_partner') redirect('/')
  if (mustChange) return <ForcedChangeScreen name={session.name} />
  const d = await partnerPortal(session.userId)
  if (!d) {
    return (
      <main className="mt-page"><div className="mt-card"><h1>Your partner account is switched off</h1><p>Please contact the institute.</p><form action={logoutAction}><button className="mt-verify" type="submit">Sign out</button></form></div></main>
    )
  }
  return <PartnerPortal {...d} />
}
