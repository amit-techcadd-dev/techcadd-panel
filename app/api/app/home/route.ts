import { withTenant } from '@/lib/db/withTenant'
import { appRoute } from '@/modules/portal/app-api'
import { myPortal, myProfile } from '@/modules/portal/service'
import { myStudy } from '@/modules/portal/study'
import { HELP_KINDS, listHelp, listNotes } from '@/modules/teaching/service'
import { listAnnouncements, listTickets, TICKET_CATEGORIES } from '@/modules/support/service'

export const dynamic = 'force-dynamic'

// Everything the web portal's home shows, in one call: fees and certificates per enrolment, courses (batches,
// attendance, grades, syllabus, tests, letters), profile, notices, tickets, notes and help requests.
export const GET = appRoute(async ({ ctx: { actor } }) => {
  const d = await withTenant(actor, async (tx) => ({
    fees: await myPortal(tx, actor), courses: await myStudy(tx, actor), profile: await myProfile(tx, actor),
    announcements: await listAnnouncements(tx, actor), tickets: await listTickets(tx, actor),
    notes: await listNotes(tx, actor), help: await listHelp(tx, actor),
  }))
  return { ...d, ticketCategories: TICKET_CATEGORIES, helpKinds: HELP_KINDS }
})
