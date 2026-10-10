export const dynamic = 'force-dynamic'
import { CertificateSignatures } from '@/components/certificate-signatures'
import { Screen } from '@/components/screen'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { authorisedSignatureInfo, getSignatureChoice, signatureImage } from '@/modules/catalog/categories'
import { listRules } from '@/modules/settings/service'

export default async function Page() {
  const b = await requirePage('Settings')
  const d = await withTenant(b.actor, async (tx) => ({
    rules: await listRules(tx), choice: await getSignatureChoice(tx), signer: await authorisedSignatureInfo(tx), image: await signatureImage(tx, { authorised: true }),
  }))
  const canEdit = b.ok('update', 'setting')
  return (
    <>
      <Screen name="settings" props={{ rules: d.rules, canEdit }} />
      {/* head office: which signatures the certificates carry, and the authorised signatory's own */}
      {(canEdit || b.isSuper) && <div className="page-container" style={{ paddingTop: 0 }}><CertificateSignatures choice={d.choice} signer={d.signer} image={d.image} canEdit={canEdit} /></div>}
    </>
  )
}
