import { TabletLink } from '@/components/hr-tablet-link'
import { withSystem } from '@/lib/db/withTenant'
import { publicBranches } from '@/modules/hr/face'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Branch tablet | techcadd', robots: { index: false } }

// The public tablet link: a branch tablet, signed out, asks head office to accept it (its name and its branch). Head
// office accepts it in Employees → Face tablets and gets the tablet's own login; the tablet then signs in with it here.
export default async function Page() {
  const branches = await withSystem((sys) => publicBranches(sys))
  return <TabletLink branches={branches} />
}
