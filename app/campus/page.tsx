import { redirect } from 'next/navigation'
import { ForcedChangeScreen } from '@/components/change-password'
import { CampusPortal } from '@/components/campus-portal'
import { getActor } from '@/lib/auth/current'
import { portalData } from '@/modules/campus/service'
import { logoutAction } from '@/app/login/actions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Campus Connect | techcadd' }

// The college's portal: only the signed-in contact's own college (modules/campus/service.ts, portalData).
export default async function Page() {
  const { session, mustChange } = await getActor({ allowMustChange: true })
  if (session.role !== 'campus_contact') redirect('/')
  if (mustChange) return <ForcedChangeScreen name={session.name} />
  const d = await portalData(session.userId)
  if (!d) {
    return (
      <main className="mt-page"><div className="mt-card"><h1>Your Campus Connect account is switched off</h1><p>Please contact the institute.</p><form action={logoutAction}><button className="mt-verify" type="submit">Sign out</button></form></div></main>
    )
  }
  return <CampusPortal {...d} />
}
