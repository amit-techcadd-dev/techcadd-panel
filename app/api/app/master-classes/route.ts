import { appRoute, body } from '@/modules/portal/app-api'
import { bookMasterClass, myMasterClasses } from '@/modules/masterclasses/service'

export const dynamic = 'force-dynamic'

// The master classes picked for this student (from yesterday on), with their seat and seats left.
export const GET = appRoute(async ({ ctx: { actor } }) => myMasterClasses(actor))

// { id, book }: "I'm interested" (book: true) or cancel the seat (book: false).
export const POST = appRoute(async ({ req, ctx: { actor } }) => {
  const b = (await body(req)) as { id?: string; book?: boolean }
  return bookMasterClass(actor, String(b.id ?? ''), b.book !== false)
})
