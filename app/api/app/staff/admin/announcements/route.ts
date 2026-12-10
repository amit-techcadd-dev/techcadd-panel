import { postAnnouncementAction } from '@/app/actions'
import { withTenant } from '@/lib/db/withTenant'
import { listBranches } from '@/modules/branches/service'
import { canPostAnnouncements, listAnnouncements } from '@/modules/support/service'
import { announcementTemplates } from '@/modules/templates/service'
import { body, unwrap } from '@/modules/portal/app-api'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'

// Staff app → Announcements (as app/(panel)/announcements): the students' notice board with the ended notices too,
// the ready-made notices (for those who post) and, for head office, the branches a notice can go to.
export const GET = staffRoute('Announcements', async ({ ctx: { actor, ok, isSuper } }) => {
  const canPost = canPostAnnouncements(actor)
  const d = await withTenant(actor, async (tx) => ({
    rows: await listAnnouncements(tx, actor, true),
    templates: canPost ? (await announcementTemplates(tx, actor.branchId)).map((t) => ({ title: t.title, body: t.body })) : [],
    branches: isSuper ? (await listBranches(tx)).map((b) => ({ id: b.id, code: b.code, name: b.name })) : [],
  }))
  return plain({ ...d, canPost, canRemove: ok('delete', 'announcement'), isSuper, actingBranchId: actor.branchId })
})

// { title, body, pinned?, endsOn? (YYYY-MM-DD), branchId? (head office: a branch, or null for every branch) }: posts a
// notice (postAnnouncementAction; a branch manager's always goes to their own branch). Returns { id }.
export const POST = staffRoute('Announcements', async ({ req }) => {
  const b = await body(req)
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  return unwrap(await postAnnouncementAction({
    title: str(b.title), body: str(b.body), pinned: b.pinned === true,
    endsOn: str(b.endsOn) || null, branchId: typeof b.branchId === 'string' && b.branchId ? b.branchId : null,
  }))
})
