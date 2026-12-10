import { withTenant } from '@/lib/db/withTenant'
import { PRESETS } from '@/lib/cert-design'
import { listDesigns } from '@/modules/events/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Certificate Designs (as app/(panel)/certificate-designs): this branch's designs and head office's, with
// who may change each and how many events use it, and the ready-made templates a new design starts from (the canvas
// itself is the panel's). The design drawings are not sent: they can be several MB; the preview is a PDF.
export const GET = staffRoute('Certificate Designs', async ({ ctx: { actor, ok } }) => {
  const designs = await withTenant(actor, (tx) => listDesigns(tx, actor))
  return plain({
    designs: designs.map((d) => ({
      id: d.id, name: d.name, branchId: d.branchId, branch: d.branch, updatedAt: d.updatedAt, editable: d.editable, usedBy: d.usedBy,
      portrait: d.design.page === 'portrait', items: d.design.els.length,
    })),
    presets: PRESETS.map((p) => ({ key: p.key, name: p.name, about: p.about })),
    isHeadOffice: !actor.branchId,
    can: { edit: ok('update', 'certdesign') },
  })
})
