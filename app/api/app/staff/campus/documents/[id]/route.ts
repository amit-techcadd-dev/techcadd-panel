import { deleteDocumentAction } from '@/app/campus-actions'
import { documentFile } from '@/modules/campus/service'
import { AppError, fileResponse, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → a Campus Connect document's file (as app/campus-files/[id]: for the staff with the tick), sent as it is.
export const GET = staffRoute<{ id: string }>('Campus Connect', async ({ ctx: { actor }, params }) => {
  const f = await documentFile({ actor, contact: null }, params.id).catch(() => null)
  if (!f) throw new AppError(404, 'The document was not found', 'not_found')
  return fileResponse({ data: f.data, mime: f.mime, fileName: f.name })
})

// Staff app → Documents → remove a document (deleteDocumentAction).
export const DELETE = staffRoute<{ id: string }>('Campus Connect', async ({ params }) => {
  unwrap(await deleteDocumentAction(params.id))
  return null
})
