import { assignFromRmAction } from '@/app/actions'
import { AppError, body, unwrap } from '@/modules/portal/app-api'
import { staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

type Item = { kind: 'call' | 'enquiry'; id: string }

// Staff app: the RM team gives transferred leads to a telecaller: { items: [{ kind, id }], userId, note? }.
// The panel's own action checks the assign tick and the person.
export const POST = staffRoute('Transferred Leads', async ({ req }) => {
  const b = await body(req)
  const items = Array.isArray(b.items) ? (b.items as Item[]).filter((x) => x && (x.kind === 'call' || x.kind === 'enquiry') && typeof x.id === 'string') : []
  if (!items.length) throw new AppError(400, 'Choose at least one lead')
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null
  return unwrap(await assignFromRmAction({ items: items.map((x) => ({ kind: x.kind, id: x.id })), userId: String(b.userId ?? ''), note }))
})
