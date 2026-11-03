import { CampusSignup } from '@/components/campus-signup'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Sign up | techcadd Campus Connect' }

// The open sign-up link: a college's TPO, staff or anyone else from it asks for a login. No sign-in; head office verifies.
export default function Page() {
  return <CampusSignup />
}
