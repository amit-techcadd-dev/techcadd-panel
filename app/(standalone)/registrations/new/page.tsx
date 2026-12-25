export const dynamic = 'force-dynamic'
import { redirect } from 'next/navigation'
import { RegistrationNew } from '@/components/registration-new'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { cachedCatalogs } from '@/modules/catalog/service'
import { callForRegistration, enquiryForRegistration, upcomingRegNo } from '@/modules/registrations/service'
import { listTemplates } from '@/modules/letters/service'
import { regLinkDetails } from '@/modules/registrations/links'

// New registration as a page of its own, outside the panel frame (no side menu), so the tablet can be handed to the
// student to fill in. A signed-in staff member with "Admit / register" is still required.
// /registrations/new?enquiry=<id> starts from that lead or visited enquiry; ?request=<id> from the details a student sent
// with a registration link (only the course and the fees are left to fill in); ?call=<id> from a random call (it becomes
// the student's lead, joined).
export default async function Page({ searchParams }: { searchParams: Promise<{ enquiry?: string; request?: string; call?: string }> }) {
  const { actor, ok, user } = await requirePage('Registration')
  if (!ok('create', 'registration')) redirect('/registrations')
  const { enquiry, request, call } = await searchParams
  const d = await withTenant(actor, async (tx) => ({ catalogs: await cachedCatalogs(tx), enquiry: enquiry ? await enquiryForRegistration(tx, actor, enquiry) : null, regNo: await upcomingRegNo(tx, actor), templates: await listTemplates(tx), request: request ? await regLinkDetails(tx, actor, request) : null, call: call && ok('read', 'call') ? await callForRegistration(tx, actor, call) : null }))
  return <RegistrationNew fromCall={d.call} request={d.request} templates={d.templates} catalogs={d.catalogs} enquiry={d.enquiry} regNo={d.regNo} branchName={user.hasBranch ? user.branchName : null} />
}
        