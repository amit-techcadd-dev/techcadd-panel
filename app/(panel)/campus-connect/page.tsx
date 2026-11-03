export const dynamic = 'force-dynamic'
import { sql } from 'drizzle-orm'
import { CampusConnectPanel } from '@/components/campus-connect-panel'
import { appOrigin, qrSvg } from '@/lib/app-url'
import { requirePage } from '@/lib/panel/base'
import { withTenant } from '@/lib/db/withTenant'
import { todayIST } from '@/lib/ist'
import { campusCounts, campusReports, listBookings, listColleges, listContacts, listDocuments, listDrives, listFeedback, listMessages, listNotices, listProgrammes, masterCalendar } from '@/modules/campus/service'

const TABS = ['requests', 'bookings', 'calendar', 'accounts', 'colleges', 'placement', 'catalogue', 'documents', 'inbox', 'notices', 'reports'] as const
type Tab = (typeof TABS)[number]

// Campus Connect, head office's side: each tab loads only its own data. ?tab=…
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; status?: string }> }) {
  const { actor, ok } = await requirePage('Campus Connect')
  const sp = await searchParams
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : 'requests'
  const link = `${await appOrigin()}/campus/signup`
  const needColleges = ['requests', 'bookings', 'accounts', 'colleges', 'placement', 'documents', 'notices'].includes(tab)
  const [counts, colleges, staff, branches] = await Promise.all([
    campusCounts(actor),
    needColleges ? listColleges(actor) : [],
    tab === 'bookings' || tab === 'colleges' ? withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string }>(sql`select u.id, u.name from users u where u.is_active and u.deleted_at is null and not exists (select 1 from user_roles ur join roles ro on ro.key = ur.role where ur.user_id = u.id and ro.kind in ('student', 'partner')) order by lower(u.name) limit 2000`)).rows) : [],
    withTenant(actor, async (tx) => (await tx.execute<{ id: string; name: string }>(sql`select id, name from branch_options()`)).rows),
  ])
  const data = {
    bookings: tab === 'bookings' ? await listBookings(actor, { status: sp.status }) : [],
    calendar: tab === 'calendar' ? await masterCalendar(actor, todayIST().slice(0, 7)) : null,
    contacts: tab === 'accounts' || tab === 'requests' ? await listContacts(actor) : [],
    drives: tab === 'placement' ? (await listDrives(actor)).map((d) => ({ ...d, createdAt: new Date(d.createdAt).toISOString() })) : [],
    programmes: tab === 'catalogue' ? (await listProgrammes()).map((p) => ({ ...p, createdAt: p.createdAt.toISOString() })) : [],
    documents: tab === 'documents' ? await listDocuments(actor) : [],
    messages: tab === 'inbox' ? await listMessages(actor) : [],
    feedback: tab === 'inbox' ? await listFeedback(actor) : [],
    notices: tab === 'notices' ? await listNotices(actor) : [],
    reports: tab === 'reports' ? await campusReports(actor) : null,
  }
  return (
    <CampusConnectPanel tab={tab} link={link} qr={await qrSvg(link, '#0f1437')} counts={counts} status={sp.status ?? ''} staff={staff} branches={branches}
      colleges={colleges.map((c) => ({ ...c, createdAt: new Date(c.createdAt).toISOString(), updatedAt: new Date(c.updatedAt).toISOString() }))} {...data}
      can={{ staff: ok('staff', 'campus'), approve: ok('approve', 'campus'), assign: ok('assign', 'campus'), complete: ok('complete', 'campus'), update: ok('update', 'campus'), create: ok('create', 'campus'), plan: ok('plan', 'campus'), export: ok('export', 'campus'), event: ok('create', 'event'), eventOpen: ok('read', 'event'), del: ok('delete', 'campus') }} />
  )
}
