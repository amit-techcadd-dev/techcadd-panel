export const dynamic = 'force-dynamic'
import { mayCorrectLocked } from '@/modules/certificates/edit'
import { CertificateDesk } from '@/components/certificate-desk'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { certificateDesk } from '@/modules/certificates/documents'
import { mayRevokeCertificate, skipsAccounts } from '@/modules/certificates/service'
import { isHeadOffice } from '@/modules/certificates/override'
import { verifyPageModeIn } from '@/modules/certificates/verify-page'
import { todayIST } from '@/modules/fees/plan'

// Documents / Certificate Requests. Filters in the address: ?q=&stage=&fee=&period=&from=&to=&course=&dept=
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; fee?: string; period?: string; from?: string; to?: string; course?: string; dept?: string }> }) {
  const { actor, ok, isSuper } = await requirePage('Certificate Requests')
  const sp = await searchParams
  const filters = { q: (sp.q ?? '').slice(0, 80), stage: sp.stage ?? '', fee: sp.fee ?? '', period: sp.period === 'this' || sp.period === 'next' ? sp.period : '', from: (sp.from ?? '').slice(0, 10), to: (sp.to ?? '').slice(0, 10), course: (sp.course ?? '').slice(0, 36), dept: (sp.dept ?? '').slice(0, 36) }
  const [data, scanPage] = await withTenant(actor, async (tx) => [await certificateDesk(tx, actor, { list: 'requests', ...filters, today: todayIST(), branchId: actor.branchId }), await verifyPageModeIn(tx)] as const)
  return (
    <CertificateDesk list="requests" data={data} scanPage={scanPage} filters={filters} showBranch={isSuper && !actor.branchId}
      can={{ request: ok('create', 'certificate'), clear: ok('clear', 'certificate'), issue: ok('approve', 'certificate'), reject: ok('reject', 'certificate'), skipAccounts: ok('approve', 'certificate') && skipsAccounts(actor), revoke: mayRevokeCertificate(actor), correctLocked: mayCorrectLocked(actor), fix: isHeadOffice(actor) }} />
  )
}
