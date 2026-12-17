'use client'

import { CourseHint } from '@/components/course-hint'
import { AddButton } from '@/components/branch-gate'
import { useEffect, useRef, useState, useTransition } from 'react'
import { BranchMatches, fillForm } from '@/components/branch-matches'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { Eye, Globe, Hand, MapPin, Pencil, PhoneCall, Plus, Trash2, UserPlus, X } from 'lucide-react'
import { createEnquiryAction, deleteLeadAction, leadRegistrationsAction, enquiryTimelineAction, followUpLeadAction, queryAllEnquiriesAction, queryEnquiriesAction, queryLeadsAction, queryMyLeadsAction, takeLeadAction, transitionEnquiryAction, updateLeadAction } from '@/app/actions'
import { FOLLOW, ListToolbar, opts, SortTh } from '@/components/list-toolbar'
import { ConfirmDelete, Err, Modal, QuickDate } from '@/components/modal'
import { GroupChip, GroupToggle, groupSizeOf } from '@/components/group-toggle'
import { LeadSupport, RmChip, TransferToRmButton } from '@/components/rm-controls'
import { cancelRegistrationRequest, RegistrationRequestsButton, RequestRegistrationForm } from '@/components/reg-requests'
import { dateFormat } from '@/lib/date-format'

const fmtDMYH = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
// loaded only on Leads for whoever has the Website leads tick (it uses the Web Leads windows, which use this file's forms)
const WebFormsNotLead = dynamic(() => import('@/components/web-forms-pending').then((m) => m.WebFormsNotLead), { ssr: false })
import type { RmState } from '@/modules/leads/rm'
import { Pager } from '@/components/pager'
import { usePagedList } from '@/components/use-paged-list'
import { cardCounts, Stat } from '@/components/summary-cards'
import type { Summaries } from '@/modules/reports/service'
import { manualNext, STATUS_LABEL, type EnquiryStatus } from '@/modules/enquiries/status'
import type { Catalogs } from '@/modules/catalog/service'
import type { VisitSummary } from '@/modules/enquiries/service'
import { DateInput } from '@/components/date-input'
import { useSelection } from '@/components/use-selection'
import { SelectAllTh, SelectTd } from '@/components/bulk-bar'
import { LeadsBulk, useBulkAllowed } from '@/components/list-bulk'
import { bulkDeleteLeadsAction } from '@/app/bulk-actions'
import { PhoneInput } from '@/components/phone-input'

export type EnquiryRow = {
  id: string
  enquiryNo: string
  status: EnquiryStatus
  createdAt: string
  nextFollowUp: string | null
  name: string
  phone: string
  firstName?: string
  lastName?: string | null
  altPhone?: string | null
  courseId?: string | null
  departmentId?: string | null
  sourceId?: string | null
  classModeId?: string | null
  course: string | null
  department: string | null
  source: string | null
  sourceUrl?: string | null // a website lead: the page its form was on
  collegeName?: string | null // a college lead: the college
  staff: string | null
  fee: number | null // paise: agreed fee, else the proposed fee
  courseFee: number | null // paise: the course's actual (full) fee
  proposedFee: number | null // paise: the discounted / proposed fee
  // Lead details
  visited: boolean // came to the branch
  visitedAt?: string | null // when they came
  interested: boolean | null // null = not asked yet
  interestPct: number | null
  callDone: boolean
  callAt: string | null // when the call was made
  callRemark: string | null
  location: string | null
  interestedBranchId: string | null
  interestedBranch: string | null // branch code
  categoryId: string | null
  groupSize?: number | null // a group of students: how many (null = one person)
  fromWeb?: boolean // came in through a website form (web_leads)
  rm?: RmState | null // the RM team: when it goes there by itself, or that it went
  category: string | null // lead category
  registeredAt: string | null // when the admission was made (null = not registered)
  regNo: string | null
  // "Request registration": who asked a counselor to register them, whom (null = any), whether it was me, the note
  regRequestBy?: string | null
  regRequestTo?: string | null
  regRequestMine?: boolean
  regRequestNote?: string | null
}

/** The lead details as the form holds them. */
/** addedAt / visitedAt: the day the lead came and the day they visited, as datetime-local text (back-dated when entered later). */
type Lead = { visited: boolean; interested: boolean | null; interestPct: number; callDone: boolean; callAt: string; callRemark: string; location: string; interestedBranchId: string; categoryId: string; addedAt: string; visitedAt: string; group: string | null }
const NEW_LEAD: Lead = { visited: false, interested: null, interestPct: 50, callDone: false, callAt: '', callRemark: '', location: '', interestedBranchId: '', categoryId: '', addedAt: '', visitedAt: '', group: null }
const isoOf = (local: string) => (local ? new Date(local).toISOString() : null)
const localOf = (iso: string | null | undefined) => (iso && !Number.isNaN(new Date(iso).getTime()) ? localInput(new Date(iso)) : '')
const leadPayload = (l: Lead) => ({
  visited: l.visited, addedAt: isoOf(l.addedAt), visitedAt: l.visited ? isoOf(l.visitedAt) : null,
  interested: l.interested, interestPct: l.interested ? l.interestPct : null, callDone: l.callDone,
  callAt: l.callDone && l.callAt ? new Date(l.callAt).toISOString() : null,
  callRemark: l.callRemark.trim() || null, location: l.location.trim() || null, interestedBranchId: l.interestedBranchId || null, categoryId: l.categoryId || null,
  groupSize: groupSizeOf(l.group),
})
/** Hot / warm / cold, from the percentage. */
export const heat = (pct: number) => (pct >= 70 ? ['Hot', 'status-green'] : pct >= 40 ? ['Warm', 'status-amber'] : ['Cold', 'status-slate'])

export function Interest({ r }: { r: Pick<EnquiryRow, 'interested' | 'interestPct'> }) {
  if (r.interested === null) return <span className="status-badge status-slate" title="Not asked yet whether they are interested: ask on the next call (Follow up)" style={{ cursor: 'help' }}>Not asked</span>
  if (!r.interested) return <span className="status-badge status-red" title="Said they are not interested" style={{ cursor: 'help' }}><span className="status-dot" />Not interested</span>
  const pct = r.interestPct ?? 0
  const [word, style] = heat(pct)
  return <span className={`status-badge ${style}`} title={`${word} lead: ${pct}% likely to join, as the caller judged it`} style={{ cursor: 'help' }}><span className="status-dot" />{pct}% · {word}</span>
}

const STATUS_STYLE: Record<EnquiryStatus, string> = {
  new: 'status-blue', contacted: 'status-slate', follow_up: 'status-amber', demo: 'status-violet',
  joined: 'status-green', not_joined: 'status-red', dead: 'status-slate',
}

/** What each status means, on hover. */
const STATUS_TIP: Record<EnquiryStatus, string> = {
  new: 'New: added, nobody has talked to them yet',
  contacted: 'Contacted: talked to once, no next step yet',
  follow_up: 'Follow-up: a next call or visit is planned',
  demo: 'Demo: came for (or booked) a demo class',
  joined: 'Joined: registered as a student',
  not_joined: 'Not joined: decided not to join for now',
  dead: 'Dead enquiry: wrong number, not interested or no reply (can be tried again)',
}

function Badge({ status }: { status: EnquiryStatus }) {
  return <span className={`status-badge ${STATUS_STYLE[status]}`} title={STATUS_TIP[status]} style={{ cursor: 'help' }}><span className="status-dot" />{STATUS_LABEL[status]}</span>
}

/** Value for a date-and-time input, in the viewer's own time zone. */
export const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
export const fmtDateTime = (iso: string | null) => (iso ? fmtDMYH(new Date(iso)) : '—')
const money = (paise: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—')
const fmtDate = (iso: string | null) => (iso ? fmtDMY(new Date(iso)) : '—')
const val = (fd: FormData, k: string) => {
  const v = fd.get(k)
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

export function EnquiriesPanel({
  rows, total, summary, visits, catalogs, canCreate, canUpdate, canDelete = false, can = { followup: canUpdate, status: canUpdate, register: true, reqreg: false, take: false }, needsBranch, mode, notify, webForms,
}: {
  rows: EnquiryRow[]
  total: number
  summary: Summaries['enquiries']
  visits?: VisitSummary // Visited enquiries screen: the numbers for all time (the screen re-counts for a chosen period)
  catalogs: Catalogs
  canCreate: boolean
  canUpdate: boolean
  canDelete?: boolean // the Delete tick (enquiry:delete): any lead / enquiry not registered yet goes to the Recycle Bin, on every list
  /** follow-ups, status changes, registering and asking for a registration are ticks of their own */
  can?: { followup: boolean; status: boolean; register: boolean; reqreg?: boolean; take?: boolean }
  needsBranch: boolean
  /** Leads, with the Website leads tick: the website forms that are not a lead yet are listed above the leads */
  webForms?: { branches: { id: string; code: string; name: string }[]; canAssign: boolean; canEdit: boolean; canDelete: boolean } | null
  /** list = visited enquiries · leads = not visited yet (web, e-mail, other) · update = search any by phone · mine = assigned to me */
  mode: 'list' | 'leads' | 'update' | 'mine'
  notify: (m: string) => void
}) {
  const list = usePagedList({ rows, total }, mode === 'mine' ? queryMyLeadsAction : mode === 'leads' ? queryLeadsAction : mode === 'update' ? queryAllEnquiriesAction : queryEnquiriesAction)
  const [pending, start] = useTransition()
  // The cards recount for the search, filters and dates (the list sends them), with the original under them.
  // Visited enquiries: a visit counts in the period it happened, a registration in the period it was made (even when the person visited earlier).
  const from = list.query.from, to = list.query.to
  const cards = cardCounts(summary, list.summary)
  const v = list.summary?.visits ?? visits
  const vOf = list.summary?.visits && visits ? visits : null // all time, no filter
  // The lead came to the office: it becomes a visited enquiry and moves to the Enquiries screen.
  const markVisited = (r: EnquiryRow) => start(async () => {
    const res = await updateLeadAction({ enquiryId: r.id, lead: { visited: true, interested: r.interested, interestPct: r.interestPct, callDone: r.callDone, callAt: r.callAt, callRemark: r.callRemark, location: r.location, interestedBranchId: r.interestedBranchId, categoryId: r.categoryId } })
    notify(res.ok ? `${r.name} visited: ${r.enquiryNo} is now a visited enquiry` : res.error)
  })
  // Leads → Take: a lead nobody holds yet goes into my My Leads
  const take = (r: EnquiryRow) => start(async () => {
    const res = await takeLeadAction(r.id)
    notify(res.ok ? `${r.name} (${r.enquiryNo}) is now yours — find it in My Leads` : res.error)
  })
  const [adding, setAdding] = useState(false)
  // One Edit dialog with two tabs: the lead details, and the status.
  const [edit, setEdit] = useState<{ row: EnquiryRow; tab: 'details' | 'status' } | null>(null)
  const [viewing, setViewing] = useState<EnquiryRow | null>(null)
  const [following, setFollowing] = useState<EnquiryRow | null>(null)
  const [deleting, setDeleting] = useState<EnquiryRow | null>(null)
  const [requesting, setRequesting] = useState<EnquiryRow | null>(null)
  // ticking rows for a bulk action: export, status, delete (leads)
  const exportList = mode === 'mine' ? 'my-leads' : mode === 'leads' ? 'leads' : mode === 'update' ? 'enquiry-update' : 'enquiries'
  const sel = useSelection(list.rows, (r) => r.id, [list.query, list.page])
  const bulkDelete = canDelete
  const canExportPicked = useBulkAllowed(exportList)
  const picks = useBulkAllowed(exportList, can.status, bulkDelete)

  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{mode === 'leads' ? 'Overview / Leads' : `Admissions / ${mode === 'update' ? 'Enquiry update' : mode === 'mine' ? 'My leads' : 'Visited enquiries'}`}</p>
          <h1>{mode === 'update' ? 'Enquiry update' : mode === 'mine' ? 'My leads' : mode === 'leads' ? 'Leads' : 'Visited enquiries'}</h1>
          <p className="subheading">{mode === 'update' ? 'Search by phone number, then update the status.' : mode === 'mine' ? 'Leads assigned to you (any branch). Call, then record the outcome.' : mode === 'leads' ? 'People who reached you through the website, e-mail or another source and have not visited yet. Open View to add a follow-up or mark the visit.' : 'People who came to the office. Open View to see every follow-up and add the next one until they register.'}</p>
        </div>
        <div className="heading-actions">
          {can.register && <RegistrationRequestsButton refresh={rows} needsBranch={needsBranch} />}
          {canUpdate && mode !== 'update' && <TransferToRmButton kind="enquiry" rows={list.rows.map((r) => ({ id: r.id, name: r.name, sub: `${r.enquiryNo} · ${r.phone}`, rm: r.rm }))} notify={notify} />}
          {canCreate && (
            <AddButton needsBranch={needsBranch} branches={catalogs.branches} onGo={() => setAdding(true)}><Plus size={17} /> {mode === 'leads' ? 'Add lead' : 'Add visited enquiry'}</AddButton>
          )}
        </div>
      </div>


      {mode === 'leads' && webForms && <WebFormsNotLead {...webForms} canOpenLead notify={notify} />}
      {mode === 'list' && v && (
        <>
          <div className="table-summary">
            <Stat value={v.visited} of={vOf?.visited} label="Visited" />
            <Stat value={v.registered} of={vOf?.registered} tone="text-green" label={`Registered${v.registeredFromEarlier ? ` (${v.registeredFromEarlier} from earlier visits)` : ''}`} />
            <Stat value={v.notRegistered} of={vOf?.notRegistered} tone="text-amber" label="Visited, not registered" />
            <Stat {...cards('followUp')} tone="text-blue" label="In follow-up now" />
          </div>
          <p className="section-hint" style={{ margin: '-4px 0 14px' }}>
            {from || to ? `Period: ${from ? fmtDate(from) : 'start'} – ${to ? fmtDate(to) : 'today'}.` : 'All time.'}{list.summary ? ' The small "of" number under each card is without any search, filter or dates.' : ''} A visit is counted in the month of the visit; a registration is counted in the month it was made, even if the person visited earlier. Registered rows are shown in green.
          </p>
        </>
      )}
      <div className="table-summary" style={mode === 'leads' || mode === 'list' ? { display: 'none' } : undefined}>
        <Stat {...cards('total')} label="Total enquiries" />
        <Stat {...cards('new')} tone="text-blue" label="New" />
        <Stat {...cards('followUp')} tone="text-amber" label="Follow-ups" />
        <Stat {...cards('joined')} tone="text-green" label="Joined" />
      </div>

      <div className="panel table-panel">
        <ListToolbar list={list} exportList={mode === 'mine' ? 'my-leads' : mode === 'leads' ? 'leads' : mode === 'update' ? 'enquiry-update' : 'enquiries'} placeholder={mode === 'update' ? 'Search by phone no.…' : 'Search name, phone or enquiry no.…'} autoFocus={mode === 'update'} dateLabel={mode === 'list' ? 'Visit date' : 'Enquiry date'}
          filters={[
            { key: 'status', label: 'Status', options: (Object.keys(STATUS_LABEL) as EnquiryStatus[]).map((k) => ({ value: k, label: STATUS_LABEL[k] })) },
            { key: 'follow', label: 'Follow-up', options: FOLLOW },
            { key: 'dept', label: 'Department', options: opts(catalogs.departments, (d) => d.id, (d) => d.name) },
            { key: 'course', label: 'Course', options: opts(catalogs.courses.filter((c) => !list.filter('dept') || c.departmentId === list.filter('dept')), (c) => c.id, (c) => c.title) },
            { key: 'source', label: 'Source', options: opts(catalogs.sources, (o) => o.id, (o) => o.value) },
            { key: 'mode', label: 'Mode', options: opts(catalogs.classModes, (o) => o.id, (o) => o.value) },
            { key: 'interest', label: 'Interest', options: [{ value: 'yes', label: 'Interested' }, { value: 'no', label: 'Not interested' }, { value: 'unset', label: 'Not asked yet' }] },
            ...(mode === 'mine' || mode === 'update' ? [{ key: 'visited', label: 'Visit', options: [{ value: 'yes', label: 'Visited' }, { value: 'no', label: 'Not visited yet' }] }] : []),
            { key: 'category', label: 'Category', options: opts(catalogs.leadCategories, (o) => o.id, (o) => o.value) },
            { key: 'call', label: 'Call', options: [{ value: 'pending', label: 'Call pending' }, { value: 'done', label: 'Call done' }] },
            { key: 'web', label: 'From website', options: [{ value: 'yes', label: 'Website forms only' }, { value: 'no', label: 'Not from website' }] },
            { key: 'wants', label: 'Wants branch', options: opts(catalogs.branches, (b) => b.id, (b) => `${b.code} — ${b.name}`) },
            ...(mode === 'mine' ? [] : [{ key: 'assigned', label: 'Assigned', options: [{ value: 'me', label: 'Assigned to me' }, { value: 'none', label: 'Unassigned' }] }]),
          ]}
          sorts={[
            { key: 'created', label: 'Newest first', dir: 'desc' }, { key: 'created', label: 'Oldest first', dir: 'asc' },
            { key: 'name', label: 'Name A–Z', dir: 'asc' }, { key: 'followup', label: 'Follow-up soonest', dir: 'asc' },
            { key: 'status', label: 'Status', dir: 'asc' }, { key: 'fee', label: 'Fee, highest', dir: 'desc' },
            { key: 'interest', label: 'Most interested', dir: 'desc' },
          ]} />
        {picks && <LeadsBulk sel={sel} exportList={canExportPicked ? exportList : undefined} query={list.query} canStatus={can.status} label={(id) => list.rows.find((r) => r.id === id)?.enquiryNo ?? ''} notify={notify} onDone={() => {}}
          del={bulkDelete ? { text: `Each ${mode === 'leads' || mode === 'mine' ? 'lead' : 'enquiry'} is removed from every list and report (it waits 30 days in the Recycle Bin). One already registered is named before you delete, with its registration.`, run: bulkDeleteLeadsAction, check: leadRegistrationsAction } : undefined} />}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>{picks && <SelectAllTh sel={sel} />}<SortTh list={list} k="created" first="desc">Enquiry no.</SortTh><SortTh list={list} k="name">Student</SortTh><th>Course</th><th>Source</th><SortTh list={list} k="interest" first="desc">Interest / category</SortTh><th>Call</th><th>Assigned</th><SortTh list={list} k="status">Status</SortTh><SortTh list={list} k="followup">Next follow-up</SortTh><th>Actions</th></tr>
            </thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.id} className={sel.isOn(r.id) ? 'row-picked' : r.registeredAt ? 'row-registered' : undefined}>
                  {picks && <SelectTd sel={sel} id={r.id} label={r.name} />}
                  <td>{mode === 'update'
                    ? <><strong className="id-text">{r.enquiryNo}</strong>{r.regNo && <small className="text-green" title="Student ID">{r.regNo}</small>}</>
                    : <strong className="id-text" title={r.enquiryNo}>{r.enquiryNo.slice(-4)}</strong>}<small>{fmtDateTime(r.createdAt)}</small></td>
                  <td><div><Link href={`/lead-cycle/${r.id}`} className="lead-name-link" title="Open the lead cycle: everything that happened, start to end"><strong>{r.name}</strong></Link><span style={{ display: 'block' }}>{r.phone}</span>{r.location && <small className="lead-loc"><MapPin size={11} /> {r.location}</small>}<GroupChip n={r.groupSize} /></div></td>
                  <td>{r.course ?? r.department ?? '—'}</td>
                  <td>{r.fromWeb ? <span className="status-badge status-blue" title="Came in through a website form (also on Web Leads)" style={{ cursor: 'help', gap: 4 }}><Globe size={11} /> {r.source ?? 'Website'}</span> : (r.source ?? '—')}{r.collegeName && <small style={{ display: 'block' }}>{r.collegeName}</small>}{r.sourceUrl && <SiteChip url={r.sourceUrl} />}</td>
                  <td><Interest r={r} />{r.category && <small><strong>{r.category}</strong></small>}{r.interestedBranch && <small>Wants {r.interestedBranch}</small>}</td>
                  <td><span className={`status-badge ${r.callDone ? 'status-green' : 'status-amber'}`} title={r.callDone ? 'Call done: they have been called' : 'Call pending: not called yet (use Follow up to record the call)'} style={{ cursor: 'help' }}><PhoneCall size={11} /> {r.callDone ? 'Done' : 'Pending'}</span>{r.callAt && <small>{fmtDateTime(r.callAt)}</small>}{r.callRemark && <small className="lead-remark" title={r.callRemark}>{r.callRemark}</small>}</td>
                  <td>{r.staff ? <span title={`Assigned to ${r.staff}: it is in their My Leads`}>{r.staff}</span> : <span className="section-hint" title="Nobody has it yet: Take it (hand icon) or share it out under Lead Distribution">Unassigned</span>}</td>
                  <td><Badge status={r.status} />{r.registeredAt && <small className="text-green" title={r.regNo ?? ''}>Registered {fmtDate(r.registeredAt)}</small>}{(mode === 'mine' || mode === 'update') && <small className={r.visited ? 'text-green' : ''}>{r.visited ? 'Visited' : 'Not visited yet'}</small>}<RmChip kind="enquiry" id={r.id} name={r.name} rm={r.rm} canHold={canUpdate} notify={notify} />{r.regRequestBy && !r.registeredAt && <small className="text-amber" title={r.regRequestNote ?? ''}>Reg. requested by {r.regRequestMine ? 'you' : r.regRequestBy}</small>}</td>
                  <td>{fmtDate(r.nextFollowUp)}</td>
                  <td>
                    <div className="row-actions">
                      <button className="filter-button icon-only" onClick={() => setViewing(r)} title="View" aria-label={`View ${r.name}`}><Eye size={15} /></button>
                      {/* everything a lead needs, on the row: take it, follow up (call, next date, remark), register or ask for it */}
                      {can.take && !r.staff && !r.registeredAt && r.status !== 'dead' && <button className="filter-button icon-only" disabled={pending} onClick={() => take(r)} title="Take this lead: it goes into your My Leads" aria-label={`Take ${r.name}`}><Hand size={15} /></button>}
                      {can.followup && r.status !== 'joined' && <button className="filter-button icon-only" onClick={() => setFollowing(r)} title="Follow up: the call, the next date and a remark" aria-label={`Follow up ${r.name}`}><PhoneCall size={15} /></button>}
                      {can.register && !r.registeredAt && r.status !== 'dead' && <Link className="filter-button icon-only" href={`/registrations/new?enquiry=${r.id}`} prefetch={false} title="Register this student" aria-label={`Register ${r.name}`}><UserPlus size={15} /></Link>}
                      {!can.register && can.reqreg && !r.registeredAt && r.status !== 'dead' && !r.regRequestBy && <button className="filter-button icon-only" onClick={() => setRequesting(r)} title="Request registration: ask a counselor to register this student" aria-label={`Request registration for ${r.name}`}><UserPlus size={15} /></button>}
                      {canUpdate && <button className="filter-button icon-only" onClick={() => setEdit({ row: r, tab: mode === 'update' && manualNext(r.status).length ? 'status' : 'details' })} title="Edit" aria-label={`Edit ${r.name}`}><Pencil size={15} /></button>}
                      {canDelete && !r.registeredAt && <button className="filter-button icon-only danger" onClick={() => setDeleting(r)} title="Delete (to the Recycle Bin)" aria-label={`Delete ${r.name}`}><Trash2 size={15} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.rows.length && !list.loading && <tr><td colSpan={picks ? 11 : 10} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>{list.filtered ? 'Nothing matches these filters.' : mode === 'leads' ? 'No leads yet.' : 'No enquiries yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager size={list.size} setSize={list.setSize} page={list.page} pages={list.pages} total={list.total} shown={list.rows.length} loading={list.loading} setPage={list.setPage} noun="enquiries" />
      </div>

      {adding && <EnquiryForm asLead={mode === 'leads'} catalogs={catalogs} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notify(m) }} />}
      {viewing && <LeadView row={viewing} notify={notify} canUpdate={canUpdate} can={can} onClose={() => setViewing(null)}
        onEdit={() => { setEdit({ row: viewing, tab: 'details' }); setViewing(null) }} onFollowUp={() => { setFollowing(viewing); setViewing(null) }}
        onStatus={() => { setEdit({ row: viewing, tab: 'status' }); setViewing(null) }} onVisited={() => { markVisited(viewing); setViewing(null) }}
        onRequestReg={() => { setRequesting(viewing); setViewing(null) }}
        onCancelReg={() => { const r = viewing; setViewing(null); start(async () => { const res = await cancelRegistrationRequest(r.id); notify(res.ok ? `Registration request for ${r.name} taken back` : res.error) }) }} />}
      {requesting && <RequestRegistrationForm enquiryId={requesting.id} name={requesting.name} onClose={() => setRequesting(null)} onDone={(m) => { setRequesting(null); notify(m) }} />}
      {following && <LeadFollowUpForm row={following} onClose={() => setFollowing(null)} onDone={(m) => { setFollowing(null); notify(m) }} />}
      {deleting && <DeleteLeadConfirm row={deleting} noun={mode === 'leads' || mode === 'mine' ? 'lead' : 'enquiry'} onClose={() => setDeleting(null)} onDone={(m) => { setDeleting(null); notify(m) }} />}
      {edit && (() => {
        const canStatus = manualNext(edit.row.status).length > 0
        const tabs = canStatus && (
          <div className="seg" style={{ marginBottom: 16 }}>
            <button type="button" className={edit.tab === 'details' ? 'on' : ''} aria-pressed={edit.tab === 'details'} onClick={() => setEdit({ ...edit, tab: 'details' })}>Lead details</button>
            <button type="button" className={edit.tab === 'status' ? 'on' : ''} aria-pressed={edit.tab === 'status'} onClick={() => setEdit({ ...edit, tab: 'status' })}>Status</button>
          </div>
        )
        const done = (m: string) => { setEdit(null); notify(m) }
        return edit.tab === 'status' && canStatus
          ? <TransitionForm row={edit.row} catalogs={catalogs} tabs={tabs} onClose={() => setEdit(null)} onDone={done} />
          : <LeadForm row={edit.row} catalogs={catalogs} tabs={tabs} onClose={() => setEdit(null)} onDone={done} />
      })()}
    </section>
  )
}


/** The lead questions, asked the same way when a lead is added and when it is updated after a call. */
/** withVisit: also the visit date (editing a visited enquiry; when one is added, it visited the day it came). */
function LeadFields({ lead, set, catalogs, withVisit }: { lead: Lead; set: (l: Lead) => void; catalogs: Catalogs; withVisit?: boolean }) {
  const choice = (label: string, on: boolean, pick: () => void) => <button type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={pick}>{label}</button>
  const now = localInput(new Date())
  return (
    <div className="lead-fields">
      <div className="form-grid">
        <QuickDate label={lead.visited ? 'Enquiry date & time' : 'Lead date & time'} required time value={lead.addedAt} onChange={(addedAt) => set({ ...lead, addedAt })} picks={[-2, -1, 0]} max={now} />
        {withVisit && lead.visited && <QuickDate label="Visit date & time" required time value={lead.visitedAt} onChange={(visitedAt) => set({ ...lead, visitedAt })} picks={[-2, -1, 0]} max={now} />}
      </div>
      <GroupToggle size={lead.group} onChange={(group) => set({ ...lead, group })} />
      <div className="lead-q">
        <span>Interested?</span>
        <div className="seg">{choice('Yes', lead.interested === true, () => set({ ...lead, interested: true }))}{choice('No', lead.interested === false, () => set({ ...lead, interested: false }))}{choice('Not asked yet', lead.interested === null, () => set({ ...lead, interested: null }))}</div>
      </div>
      {lead.interested === true && (
        <div className="lead-q">
          <span>How interested? <strong>{lead.interestPct}% · {heat(lead.interestPct)[0]}</strong></span>
          <input type="range" min={0} max={100} step={5} value={lead.interestPct} onChange={(e) => set({ ...lead, interestPct: Number(e.target.value) })} aria-label="Interest percentage" />
        </div>
      )}
      <div className="lead-q">
        <span>Call done?</span>
        <div className="seg">{choice('Yes', lead.callDone, () => set({ ...lead, callDone: true, callAt: lead.callAt || localInput(new Date()) }))}{choice('No', !lead.callDone, () => set({ ...lead, callDone: false }))}</div>
      </div>
      {lead.callDone && (
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <label>Call date &amp; time<DateInput type="datetime-local" value={lead.callAt} max={localInput(new Date())} onChange={(e) => set({ ...lead, callAt: e.target.value })} /></label>
        </div>
      )}
      <div className="form-grid">
        <label>Enquiry location<input value={lead.location} maxLength={200} onChange={(e) => set({ ...lead, location: e.target.value })} placeholder="Area / city the person is from" /></label>
        <label>Interested in which branch
          <select value={lead.interestedBranchId} onChange={(e) => set({ ...lead, interestedBranchId: e.target.value })}><option value="">Not decided</option>{catalogs.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select>
        </label>
        <label>Lead category
          <select value={lead.categoryId} onChange={(e) => set({ ...lead, categoryId: e.target.value })}><option value="">{catalogs.leadCategories.length ? '—' : 'No categories yet (add under Lead Categories)'}</option>{catalogs.leadCategories.map((c) => <option key={c.id} value={c.id}>{c.value}</option>)}</select>
        </label>
      </div>
      <label className="full-label">Call remark<textarea value={lead.callRemark} maxLength={500} onChange={(e) => set({ ...lead, callRemark: e.target.value })} placeholder="What did the person say on the call?" /></label>
    </div>
  )
}

/** Edit a lead: who the person is, the course and fee (a website form brings only a name and a phone), and the lead details. */
export function LeadForm({ row, catalogs, tabs, onClose, onDone }: { row: EnquiryRow; catalogs: Catalogs; tabs?: React.ReactNode; onClose: () => void; onDone: (m: string) => void }) {
  const [lead, setLead] = useState<Lead>({ visited: row.visited, interested: row.interested, interestPct: row.interestPct ?? 50, callDone: row.callDone, callAt: row.callAt ? localInput(new Date(row.callAt)) : '', callRemark: row.callRemark ?? '', location: row.location ?? '', interestedBranchId: row.interestedBranchId ?? '', categoryId: row.categoryId ?? '', addedAt: localOf(row.createdAt), visitedAt: localOf(row.visitedAt ?? (row.visited ? row.createdAt : null)), group: row.groupSize ? String(row.groupSize) : null })
  const rupees = (p: number | null) => (p != null ? String(p / 100) : '')
  const [b, setB] = useState({
    firstName: row.firstName ?? row.name, lastName: row.lastName ?? '', phone: row.phone, altPhone: row.altPhone ?? '',
    sourceId: row.sourceId ?? '', classModeId: row.classModeId ?? '', departmentId: row.departmentId ?? '', courseId: row.courseId ?? '',
    actual: rupees(row.courseFee), offer: rupees(row.proposedFee),
  })
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const courses = catalogs.courses.filter((c) => !b.departmentId || c.departmentId === b.departmentId)
  // Rows from screens that do not carry the person's ids: only the lead details can be edited there.
  const withBasics = row.firstName !== undefined
  function save(e: React.FormEvent) {
    e.preventDefault()
    if (b.actual && b.offer && Number(b.offer) > Number(b.actual)) return setError('The discounted fee cannot be more than the actual fee')
    start(async () => {
      const basics = withBasics ? {
        person: { firstName: b.firstName.trim(), lastName: b.lastName.trim() || null, phone: b.phone.trim(), altPhone: b.altPhone.trim() || null },
        sourceId: b.sourceId || null, classModeId: b.classModeId || null, departmentId: b.departmentId || null, courseId: b.courseId || null,
        courseFee: b.actual ? Math.round(Number(b.actual) * 100) : null, proposedFee: b.offer ? Math.round(Number(b.offer) * 100) : null,
      } : undefined
      const res = await updateLeadAction({ enquiryId: row.id, lead: leadPayload(lead), basics })
      if (!res.ok) return setError(res.error)
      onDone(`Lead saved: ${row.enquiryNo}`)
    })
  }
  const pick = (label: string, value: string, set: (v: string) => void, opts: { id: string; value: string }[]) => (
    <label>{label}<select value={value} onChange={(e) => set(e.target.value)}><option value="">—</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select></label>
  )
  const fromWebsite = !!row.sourceUrl || !!row.collegeName || catalogs.sources.find((o) => o.id === row.sourceId)?.value === 'Website'
  return (
    <Modal title={`Edit — ${row.enquiryNo}`} onClose={onClose}>
      <form onSubmit={save}>
        <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · {row.phone} · {row.course ?? row.department ?? 'no course yet'} · <strong>{STATUS_LABEL[row.status]}</strong>{row.sourceUrl && <SiteChip url={row.sourceUrl} />}</p>
        {tabs}
        {withBasics && <>
          <div className="form-grid">
            <label>First name<span className="required-mark">*</span><input required maxLength={100} value={b.firstName} onChange={(e) => setB({ ...b, firstName: e.target.value })} /></label>
            <label>Last name<input maxLength={100} value={b.lastName} onChange={(e) => setB({ ...b, lastName: e.target.value })} placeholder="Optional" /></label>
            <label>Contact no.<span className="required-mark">*</span><PhoneInput required value={b.phone} onChange={(v) => setB({ ...b, phone: v })} /></label>
            <label>Alternate no.<PhoneInput value={b.altPhone} onChange={(v) => setB({ ...b, altPhone: v })} placeholder="Optional" /></label>
            {/* a lead the website sent keeps its source: it came from the website, whatever is picked later */}
            {fromWebsite
              ? <label>{row.visited ? 'Source of enquiry' : 'Lead came from'}<select value={b.sourceId} disabled title="This lead came from the website form, so its source cannot be changed">{catalogs.sources.filter((o) => o.id === b.sourceId).map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}{!b.sourceId && <option value="">Website</option>}</select><small className="reg-note">Came from the website form — cannot be changed.</small></label>
              : pick(row.visited ? 'Source of enquiry' : 'Lead came from', b.sourceId, (v) => setB({ ...b, sourceId: v }), catalogs.sources)}
            {pick('Mode of classes', b.classModeId, (v) => setB({ ...b, classModeId: v }), catalogs.classModes)}
            <label>Department
              <select value={b.departmentId} onChange={(e) => { const d = e.target.value; setB({ ...b, departmentId: d, courseId: catalogs.courses.some((c) => c.id === b.courseId && (!d || c.departmentId === d)) ? b.courseId : '' }) }}><option value="">—</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </label>
            <label>Course
              <select value={b.courseId} onChange={(e) => { const c = catalogs.courses.find((x) => x.id === e.target.value); setB({ ...b, courseId: e.target.value, departmentId: c?.departmentId ?? b.departmentId, actual: c?.baseFee ? String(c.baseFee / 100) : b.actual }) }}><option value="">{courses.length ? '—' : 'No courses defined yet'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
              <CourseHint course={catalogs.courses.find((c) => c.id === b.courseId)} />
            </label>
            <label>Actual fee (₹)<input type="number" min="0" step="1" value={b.actual} onChange={(e) => setB({ ...b, actual: e.target.value })} placeholder="Full course fee" /></label>
            <label>Discounted / proposed fee (₹)<input type="number" min="0" step="1" value={b.offer} onChange={(e) => setB({ ...b, offer: e.target.value })} placeholder="Fee offered to the student" />
              {b.actual && b.offer && Number(b.actual) >= Number(b.offer) && <small style={{ color: 'var(--muted)', fontWeight: 400 }}>Discount: ₹{(Number(b.actual) - Number(b.offer)).toLocaleString('en-IN')}{Number(b.actual) > 0 ? ` (${Math.round(((Number(b.actual) - Number(b.offer)) / Number(b.actual)) * 100)}%)` : ''}</small>}
            </label>
          </div>
          <h3 className="form-section">Lead details</h3>
        </>}
        <LeadFields lead={lead} set={setLead} catalogs={catalogs} withVisit />
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save lead'}</button>
        </div>
      </form>
    </Modal>
  )
}

type TimelineRow = { id: string; at: string; by: string | null; fromStatus: EnquiryStatus | null; toStatus: EnquiryStatus; followUpDate: string | null; note: string | null }

/** Everything about one lead, its follow-up history, and what can be done next. */
function LeadView({ row, notify, canUpdate, can, onClose, onEdit, onFollowUp, onStatus, onVisited, onRequestReg, onCancelReg }: {
  row: EnquiryRow; notify: (m: string) => void; canUpdate: boolean; can: { followup: boolean; status: boolean; register: boolean; reqreg?: boolean }; onClose: () => void; onEdit: () => void; onFollowUp: () => void; onStatus: () => void; onVisited: () => void
  onRequestReg: () => void; onCancelReg: () => void
}) {
  const [history, setHistory] = useState<TimelineRow[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    enquiryTimelineAction(row.id).then((res) => { if (!live) return; if (res.ok) setHistory(res.data ?? []); else setError(res.error) })
    return () => { live = false }
  }, [row.id])
  const items: [string, React.ReactNode][] = [
    ['Name', row.name], ['Contact no.', row.phone], [row.visited ? 'Enquiry no.' : 'Lead no.', row.enquiryNo],
    ['Group of students', row.groupSize ? `Yes — ${row.groupSize} students` : 'No'],
    ['Added on', fmtDateTime(row.createdAt)], ['Came from', row.sourceUrl ? <span key="src">{row.source ?? 'Website'}{row.collegeName ? ` · ${row.collegeName}` : ''}<SiteChip url={row.sourceUrl} /></span> : row.collegeName ? `${row.source ?? 'College'} · ${row.collegeName}` : row.source ?? '—'], ['Assigned to', row.staff ?? '—'],
    ['Course', row.course ?? row.department ?? '—'], ['Actual fee', money(row.courseFee)], ['Discounted / proposed fee', money(row.proposedFee)],
    ['Status', <Badge key="s" status={row.status} />],
    ['Interest', <Interest key="i" r={row} />], ['Last call', row.callDone ? fmtDateTime(row.callAt) : 'Not called yet'], ['Next follow-up', fmtDate(row.nextFollowUp)],
    ['Location', row.location ?? '—'], ['Wants branch', row.interestedBranch ?? '—'], ['Visited', row.visited ? (row.visitedAt ? `Yes — ${fmtDateTime(row.visitedAt)}` : 'Yes') : 'Not visited yet'],
    ['Registered', row.registeredAt ? `${fmtDate(row.registeredAt)}${row.regNo ? ` · ${row.regNo}` : ''}` : 'Not registered'],
    ['Lead category', row.category ?? '—'],
    ...(row.regRequestBy && !row.registeredAt ? [['Registration requested', `By ${row.regRequestMine ? 'you' : row.regRequestBy}${row.regRequestTo ? ` · for ${row.regRequestTo}` : ' · any counselor'}${row.regRequestNote ? ` · ${row.regRequestNote}` : ''}`] as [string, React.ReactNode]] : []),
  ]
  return (
    <Modal title={`${row.visited ? 'Visited enquiry' : 'Lead'} — ${row.name}`} onClose={onClose}>
      <dl className="detail-list">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="detail-note"><span>Call remark</span>{row.callRemark ?? '—'}</div>
      {!row.registeredAt && !['joined', 'dead'].includes(row.status) && <LeadSupport kind="enquiry" id={row.id} name={row.name} refNo={row.enquiryNo} rm={row.rm} canAct={canUpdate} notify={notify} onDone={onClose} />}
      <p className="eyebrow" style={{ margin: '18px 0 0' }}>Follow-ups and history</p>
      {!history && !error && <p className="section-hint" style={{ margin: '8px 0 0' }}>Loading…</p>}
      {history?.map((h) => (
        <div className="detail-note" key={h.id} style={{ marginTop: 8 }}>
          <span>{fmtDateTime(h.at)}{h.by ? ` · ${h.by}` : ''} · {h.fromStatus && h.fromStatus !== h.toStatus ? `${STATUS_LABEL[h.fromStatus]} → ` : ''}{STATUS_LABEL[h.toStatus]}</span>
          {[h.note, h.followUpDate && `Next follow-up: ${fmtDate(h.followUpDate)}`].filter(Boolean).join('\n') || '—'}
        </div>
      ))}
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Close</button>
        {canUpdate && <button type="button" className="button secondary" onClick={onEdit}><Pencil size={14} /> Edit</button>}
        {can.status && manualNext(row.status).length > 0 && <button type="button" className="button secondary" onClick={onStatus}>Change status</button>}
        {canUpdate && !row.visited && <button type="button" className="button secondary" title="The person came to the office: make this a visited enquiry" onClick={onVisited}>Mark visited</button>}
        {can.reqreg && !row.registeredAt && row.status !== 'dead' && !row.regRequestBy && <button type="button" className="button secondary" onClick={onRequestReg} title="Ask a counselor to register this student; it counts for you in Team Progress">Request registration</button>}
        {!row.registeredAt && row.regRequestMine && <button type="button" className="button secondary" onClick={onCancelReg} title="Take your registration request back">Take request back</button>}
        {can.register && !row.registeredAt && row.status !== 'dead' && <Link className="button secondary" href={`/registrations/new?enquiry=${row.id}`} prefetch={false} title="Open the registration page with this person's details filled in">Register</Link>}
        {can.followup && row.status !== 'joined' && <button type="button" className="button primary" onClick={onFollowUp}><PhoneCall size={14} /> Add follow-up</button>}
      </div>
    </Modal>
  )
}

/** A follow-up call on a lead: when you called, what was said, and when to call next. */
export function LeadFollowUpForm({ row, onClose, onDone }: { row: EnquiryRow; onClose: () => void; onDone: (m: string) => void }) {
  const [calledAt, setCalledAt] = useState(localInput(new Date()))
  const [next, setNext] = useState('')
  const [interested, setInterested] = useState<boolean | null>(row.interested)
  const [pct, setPct] = useState(row.interestPct ?? 50)
  const [remark, setRemark] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const choice = (label: string, on: boolean, pick: () => void) => <button type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={pick}>{label}</button>
  function submit(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await followUpLeadAction({ enquiryId: row.id, calledAt: calledAt ? new Date(calledAt).toISOString() : null, nextFollowUp: next, interested, interestPct: interested ? pct : null, callRemark: remark.trim() || null })
      if (!res.ok) return setError(res.error)
      onDone(`Follow-up saved: ${row.enquiryNo}`)
    })
  }
  return (
    <Modal title={`Follow-up call — ${row.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · {row.phone} · {row.enquiryNo}{row.nextFollowUp ? ` · follow-up was due ${fmtDate(row.nextFollowUp)}` : ''}</p>
        <div className="form-grid">
          <QuickDate label="When did you call?" time value={calledAt} onChange={setCalledAt} picks={[-1, 0]} max={localInput(new Date())} />
          <QuickDate label="Next follow-up date" required value={next} onChange={setNext} picks={[0, 1, 3, 7]} />
        </div>
        <div className="lead-fields" style={{ marginTop: 15 }}>
          <div className="lead-q">
            <span>Interested?</span>
            <div className="seg">{choice('Yes', interested === true, () => setInterested(true))}{choice('No', interested === false, () => setInterested(false))}{choice('Not asked yet', interested === null, () => setInterested(null))}</div>
          </div>
          {interested === true && (
            <div className="lead-q">
              <span>How interested? <strong>{pct}% · {heat(pct)[0]}</strong></span>
              <input type="range" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} aria-label="Interest percentage" />
            </div>
          )}
          <label className="full-label" style={{ marginTop: 0 }}>Call remark<textarea value={remark} maxLength={500} onChange={(e) => setRemark(e.target.value)} placeholder="What did the person say on this call?" /></label>
        </div>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save follow-up'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** asLead: a lead from the website, e-mail or another source (not visited yet). Otherwise a visited enquiry: the person is in the office. */
function EnquiryForm({ asLead, catalogs, onClose, onDone }: { asLead: boolean; catalogs: Catalogs; onClose: () => void; onDone: (m: string) => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const [deptId, setDeptId] = useState('')
  const [occId, setOccId] = useState('')
  const [courseId, setCourseId] = useState('')
  const [actual, setActual] = useState('') // the course's actual fee, in rupees; filled from the course, editable
  const [offer, setOffer] = useState('') // the discounted / proposed fee, in rupees
  const [lead, setLead] = useState<Lead>(() => ({ ...NEW_LEAD, visited: !asLead, addedAt: localInput(new Date()) }))
  const [phone, setPhone] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const occName = catalogs.occupationTypes.find((o) => o.id === occId)?.value
  const courses = catalogs.courses.filter((c) => !deptId || c.departmentId === deptId)

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    if (actual && offer && Number(offer) > Number(actual)) return setError('The discounted fee cannot be more than the actual fee')
    start(async () => {
      const res = await createEnquiryAction({
        person: { firstName: val(fd, 'firstName') ?? '', lastName: val(fd, 'lastName'), phone: val(fd, 'phone') ?? '', altPhone: val(fd, 'altPhone') },
        lead: { ...leadPayload(lead), visited: !asLead },
        occupation: occId
          ? { typeId: occId, schoolOrCollege: val(fd, 'school'), qualification: val(fd, 'qualification'), semester: val(fd, 'semester'), jobRole: val(fd, 'jobRole'), company: val(fd, 'company'), skills: val(fd, 'skills'), country: val(fd, 'country') }
          : undefined,
        sourceId: val(fd, 'sourceId'), departmentId: deptId || null, courseId: courseId || null, classModeId: val(fd, 'classModeId'),
        courseFee: actual ? Math.round(Number(actual) * 100) : null, proposedFee: offer ? Math.round(Number(offer) * 100) : null,
        followUpDate: val(fd, 'followUpDate'), expectedJoinDate: val(fd, 'expectedJoin'), remarks: val(fd, 'remarks'),
      })
      if (!res.ok) return setError(res.error)
      onDone(`${asLead ? 'Lead' : 'Visited enquiry'} ${res.data?.enquiryNo} saved${res.data?.existingPerson ? ' (existing student matched by phone)' : ''}`)
    })
  }

  const sel = (name: string, label: string, opts: { id: string; value: string }[], req = false) => (
    <label>{label}{req && <span className="required-mark">*</span>}
      <select name={name} required={req} defaultValue=""><option value="" disabled={req}>{req ? `Select ${label.toLowerCase()}` : '—'}</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select>
    </label>
  )

  return (
    <Modal title={asLead ? 'Add lead' : 'Add visited enquiry'} onClose={onClose}>
      <form ref={formRef} onSubmit={submit}>
        <div className="form-grid">
          <label>First name<span className="required-mark">*</span><input name="firstName" required /></label>
          <label>Last name<input name="lastName" placeholder="Optional" /></label>
          <label>Contact no.<span className="required-mark">*</span><PhoneInput name="phone" required onChange={setPhone} /></label>
          <label>Alternate no.<PhoneInput name="altPhone" placeholder="Optional" /></label>
          <BranchMatches phone={phone} onUse={(m) => fillForm(formRef.current, { firstName: m.firstName, lastName: m.lastName, altPhone: m.altPhone })} />
          <label>Current status{!asLead && <span className="required-mark">*</span>}
            <select value={occId} onChange={(e) => setOccId(e.target.value)} required={!asLead}><option value="" disabled={!asLead}>{asLead ? '—' : 'Select current status'}</option>{catalogs.occupationTypes.map((o) => <option key={o.id} value={o.id}>{o.value}</option>)}</select>
          </label>
          {occName === 'Student' && <><label>School/college name<input name="school" /></label><label>Qualification<input name="qualification" /></label><label>Semester<input name="semester" placeholder="Optional" /></label></>}
          {occName === 'Working' && <><label>Job role<input name="jobRole" /></label><label>Qualification<input name="qualification" /></label><label>Company name<input name="company" /></label></>}
          {occName === 'Unemployed' && <><label>Skills<input name="skills" /></label><label>Qualification<input name="qualification" /></label></>}
          {occName === 'Abroad' && <><label>Country<input name="country" /></label><label>Qualification<input name="qualification" /></label><label>School/college name<input name="school" /></label></>}
          {sel('classModeId', 'Mode of classes', catalogs.classModes, !asLead)}
          {sel('sourceId', asLead ? 'Lead came from' : 'Source of enquiry', asLead ? catalogs.sources.filter((s) => !['Random call', 'Direct visit'].includes(s.value)) : catalogs.sources, true)}
          <label>Department{!asLead && <span className="required-mark">*</span>}
            <select value={deptId} onChange={(e) => { setDeptId(e.target.value); setCourseId('') }} required={!asLead}><option value="" disabled={!asLead}>{asLead ? '—' : 'Select department'}</option>{catalogs.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          <label>Course<select name="courseId" value={courseId} onChange={(e) => { const c = courses.find((x) => x.id === e.target.value); setCourseId(e.target.value); if (c?.baseFee) setActual(String(c.baseFee / 100)) }}><option value="">{courses.length ? '—' : 'No courses defined yet'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select><CourseHint course={courses.find((c) => c.id === courseId)} /></label>
          <label>Actual fee (₹)<input name="courseFee" type="number" min="0" step="1" value={actual} onChange={(e) => setActual(e.target.value)} placeholder="Full course fee" /></label>
          <label>Discounted / proposed fee (₹)<input name="proposedFee" type="number" min="0" step="1" value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="Fee offered to the student" />
            {actual && offer && Number(actual) >= Number(offer) && <small style={{ color: 'var(--muted)', fontWeight: 400 }}>Discount: ₹{(Number(actual) - Number(offer)).toLocaleString('en-IN')}{Number(actual) > 0 ? ` (${Math.round(((Number(actual) - Number(offer)) / Number(actual)) * 100)}%)` : ''}</small>}
          </label>
          <label>Follow-up date<DateInput name="followUpDate" type="date" /></label>
          <label>Expected to join<DateInput name="expectedJoin" type="date" /></label>
        </div>
        <label className="full-label">Remarks<textarea name="remarks" /></label>
        <h3 className="form-section">Lead details</h3>
        <LeadFields lead={lead} set={setLead} catalogs={catalogs} />
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : asLead ? 'Save lead' : 'Save enquiry'}</button>
        </div>
      </form>
    </Modal>
  )
}

function TransitionForm({ row, catalogs, tabs, onClose, onDone }: { row: EnquiryRow; catalogs: Catalogs; tabs?: React.ReactNode; onClose: () => void; onDone: (m: string) => void }) {
  const options = manualNext(row.status)
  const [to, setTo] = useState<EnquiryStatus>(options[0])
  const [error, setError] = useState('')
  const [pending, start] = useTransition()

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    start(async () => {
      const res = await transitionEnquiryAction({
        enquiryId: row.id, to: to as Exclude<EnquiryStatus, 'new'>,
        followUpDate: val(fd, 'followUpDate'), notJoinedReasonId: val(fd, 'reason'), note: val(fd, 'note'),
      })
      if (!res.ok) return setError(res.error)
      onDone(`${row.enquiryNo} → ${STATUS_LABEL[to]}`)
    })
  }

  return (
    <Modal title={`Edit — ${row.enquiryNo}`} onClose={onClose}>
      <p className="section-hint" style={{ margin: '-8px 0 14px' }}>{row.name} · {row.phone} · now <strong>{STATUS_LABEL[row.status]}</strong></p>
      {tabs}
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>New status<span className="required-mark">*</span>
            <select value={to} onChange={(e) => setTo(e.target.value as EnquiryStatus)}>{options.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          </label>
          {(to === 'follow_up' || to === 'demo') && <label>{to === 'demo' ? 'Demo date' : 'Follow-up date'}{to === 'follow_up' && <span className="required-mark">*</span>}<DateInput name="followUpDate" type="date" required={to === 'follow_up'} /></label>}
          {to === 'not_joined' && <label>Reason<span className="required-mark">*</span><select name="reason" required defaultValue=""><option value="" disabled>Select reason</option>{catalogs.notJoinedReasons.map((r) => <option key={r.id} value={r.id}>{r.value}</option>)}</select></label>}
        </div>
        <label className="full-label">Note<textarea name="note" placeholder="What was discussed?" /></label>
        {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Update status'}</button>
        </div>
      </form>
    </Modal>
  )
}

/** A website lead's site: a small link chip with the host name; the full page address on hover. */
function SiteChip({ url }: { url: string }) {
  return <a className="src-chip" href={url} target="_blank" rel="noreferrer noopener" title={`The page the form was filled on: ${url}`}><Globe size={10} />{hostOf(url)}</a>
}

/** 'https://www.techcaddludhiana.com/x' -> 'techcaddludhiana.com' */
function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url.slice(0, 40) }
}

/**
 * Delete one lead / enquiry. A registered one: the registration is named, and someone with "Registrations → Delete"
 * deletes it together with the lead (with a reason; its payments are cancelled, both wait 30 days in the Recycle Bin).
 */
function DeleteLeadConfirm({ row, noun, onClose, onDone }: { row: { id: string; enquiryNo: string; name: string; phone: string }; noun: string; onClose: () => void; onDone: (m: string) => void }) {
  const [info, setInfo] = useState<{ canDeleteRegistrations: boolean; regs: string[] } | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let on = true
    void leadRegistrationsAction([row.id]).then((r) => { if (!on) return; if (r.ok) setInfo({ canDeleteRegistrations: r.data!.canDeleteRegistrations, regs: r.data!.leads[0]?.regs.map((x) => x.regNo) ?? [] }); else setErr(r.error) })
    return () => { on = false }
  }, [row.id])
  const Noun = noun[0].toUpperCase() + noun.slice(1)
  if (!info) return <Modal title={`Delete ${noun} — ${row.enquiryNo}`} onClose={onClose}>{err ? <Err msg={err} /> : <p className="section-hint" style={{ margin: 0 }}>Checking…</p>}</Modal>
  const regs = info.regs
  if (regs.length && !info.canDeleteRegistrations) return (
    <Modal title={`Delete ${noun} — ${row.enquiryNo}`} onClose={onClose}>
      <p style={{ margin: 0, fontSize: 14 }}><strong>{row.name}</strong> is registered: <strong>{regs.join(', ')}</strong>. To delete this {noun}, its registration must be deleted too, which needs <b>Registrations → Delete</b>. Ask head office.</p>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>OK</button></div>
    </Modal>
  )
  return <ConfirmDelete title={regs.length ? `Delete ${noun} ${row.enquiryNo} and registration ${regs.join(', ')}?` : `Delete ${noun} — ${row.enquiryNo}`}
    text={regs.length
      ? `${row.name} (${row.phone}) is registered: ${regs.join(', ')}. Deleting this ${noun} also deletes the registration: its payments are cancelled (the receipts show CANCELLED), a certificate issued is revoked, and both wait 30 days in the Recycle Bin.`
      : `${row.name} (${row.phone}) will be removed from every list and report. It waits 30 days in the Recycle Bin, where it can be restored.`}
    askReason={regs.length > 0} onClose={onClose}
    onConfirm={async (reason) => { const res = await deleteLeadAction(row.id, regs.length ? reason : null); if (!res.ok) return res.error; onDone(regs.length ? `${Noun} ${row.enquiryNo} and registration ${regs.join(', ')} deleted` : `${Noun} ${row.enquiryNo} deleted`) }} />
}
