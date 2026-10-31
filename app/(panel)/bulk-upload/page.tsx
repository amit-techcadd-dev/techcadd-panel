export const dynamic = 'force-dynamic'
import { BulkUpload } from '@/components/bulk-upload'
import { requirePage } from '@/lib/panel/base'
import { uploadKinds } from '@/modules/import/bulk'

// Bulk Upload: pick what to upload and the columns, download that sample sheet, fill it, check it, upload it.
export default async function Page() {
  const { actor, isSuper, branches, ok } = await requirePage('Bulk Upload')
  return <BulkUpload kinds={uploadKinds(actor)} isSuper={isSuper} branches={isSuper ? branches.map((b) => ({ id: b.id, name: b.name })) : []}
    actingBranchId={actor.branchId} canFollowUp={{ calls: ok('followup', 'call'), leads: ok('followup', 'enquiry') }} />
}
