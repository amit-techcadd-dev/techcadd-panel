import { appOrigin, qrSvg } from '@/lib/app-url'
import { todayIST } from '@/lib/ist'
import { campusCounts, campusReports, listBookings, listColleges, listContacts, listDocuments, listDrives, listFeedback, listMessages, listNotices, listProgrammes, masterCalendar } from '@/modules/campus/service'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'
import { branchOptions, campusCan, plainCollege, staffOptions } from './shared'

export const dynamic = 'force-dynamic'

const TABS = ['requests', 'bookings', 'calendar', 'accounts', 'colleges', 'placement', 'catalogue', 'documents', 'inbox', 'notices', 'reports'] as const
type Tab = (typeof TABS)[number]

// Staff app → Campus Connect (app/(panel)/campus-connect), head office's side: each tab loads only its own data, as the
// panel page does. ?tab=requests|bookings|calendar|accounts|colleges|placement|catalogue|documents|inbox|notices|reports
// · status= (bookings) · month=YYYY-MM (calendar). Always: the counts on the tabs, the open sign-up link and its QR
// code (SVG), the staff and branches a booking can be given to, and the ticks.
export const GET = staffRoute('Campus Connect', async ({ ctx: { actor, ok }, url }) => {
  const t = url.searchParams.get('tab') ?? ''
  const tab: Tab = TABS.includes(t as Tab) ? (t as Tab) : 'requests'
  const status = url.searchParams.get('status') ?? ''
  const m = url.searchParams.get('month') ?? ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : todayIST().slice(0, 7)
  const link = `${await appOrigin()}/campus/signup`
  const needColleges = ['requests', 'bookings', 'accounts', 'colleges', 'placement', 'documents', 'notices'].includes(tab)
  const [counts, colleges, staff, branches] = await Promise.all([
    campusCounts(actor),
    needColleges ? listColleges(actor) : [],
    tab === 'bookings' || tab === 'colleges' || tab === 'calendar' ? staffOptions(actor) : [],
    branchOptions(actor),
  ])
  return plain({
    tab, status, link, qr: await qrSvg(link, '#0f1437'), counts, staff, branches,
    colleges: colleges.map(plainCollege),
    bookings: tab === 'bookings' ? await listBookings(actor, { status }) : [],
    calendar: tab === 'calendar' ? { month, ...(await masterCalendar(actor, month)) } : null,
    contacts: tab === 'accounts' || tab === 'requests' ? await listContacts(actor) : [],
    drives: tab === 'placement' ? await listDrives(actor) : [],
    programmes: tab === 'catalogue' ? await listProgrammes() : [],
    documents: tab === 'documents' ? await listDocuments(actor) : [],
    messages: tab === 'inbox' ? await listMessages(actor) : [],
    feedback: tab === 'inbox' ? await listFeedback(actor) : [],
    notices: tab === 'notices' ? await listNotices(actor) : [],
    reports: tab === 'reports' ? await campusReports(actor) : null,
    can: campusCan(ok),
  })
})
