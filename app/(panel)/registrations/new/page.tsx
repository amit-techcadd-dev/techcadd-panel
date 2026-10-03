export const dynamic = 'force-dynamic'
import { redirect } from 'next/navigation'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { loadCatalogs } from '@/modules/catalog/service'
import { enquiryForRegistration } from '@/modules/registrations/service'

// New registration, as a page. /registrations/new?enquiry=<id> starts from that lead or visited enquiry.
export default async function Page({ searchParams }: { searchParams: Promise<{ enquiry?: string }> }) {
  const { actor, ok } = await requirePage('Registration')
  if (!ok('create', 'registration')) redirect('/registrations')
  const { enquiry } = await searchParams
  const d = await withTenant(actor, async (tx) => ({ catalogs: await loadCatalogs(tx), enquiry: enquiry ? await enquiryForRegistration(tx, actor, enquiry) : null }))
  return <Screen name="registrationNew" props={{ catalogs: d.catalogs, enquiry: d.enquiry }} />
}
