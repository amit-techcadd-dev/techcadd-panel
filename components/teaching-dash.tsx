'use client'
// The teaching dashboard (trainer, academic manager, Online Academic Manager): the day's work in the order it happens.
// Every line opens the page where it is done: the trainer's own batch in My Classes (on that day), another trainer's
// batch in Class Management, students without a batch on Batches, trainers' requests on Requests from Trainers.
import Link from 'next/link'
import { AlertTriangle, BadgeCheck, CalendarClock, CalendarX2, ChevronRight, ClipboardCheck, FolderCheck, HandHelping, MessageSquareShare, UserX, Users, Wifi } from 'lucide-react'
import type { TeachDash, TeachClass } from '@/modules/home/teaching-dash'

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
const myBatch = (id: string, extra = '') => `/my-classes?batch=${id}${extra}`
const open = (mine: boolean, id: string, extra = '') => (mine ? myBatch(id, extra) : `/class-management?batch=${id}`)

function Kpi({ href, icon: Icon, label, value, note, tone }: { href: string; icon: typeof Users; label: string; value: string | number; note?: string; tone: 'blue' | 'green' | 'amber' | 'red' | 'violet' }) {
  return (
    <Link href={href} className={`panel td-kpi tone-${tone}`} title={`Open: ${label}`}>
      <span className="td-kpi-ico"><Icon size={18} /></span>
      <span className="td-kpi-text"><strong>{value}</strong><span>{label}</span>{note && <small>{note}</small>}</span>
    </Link>
  )
}

function Status({ c }: { c: TeachClass }) {
  if (c.holiday) return <span className="status-badge status-slate" title={c.holiday}><span className="status-dot" />Holiday</span>
  if (c.marked) return <span className="status-badge status-green"><span className="status-dot" />Marked · {c.present} of {c.students} present</span>
  return <span className="status-badge status-amber"><span className="status-dot" />Not marked yet</span>
}

function Card({ title, sub, href, linkText, children }: { title: string; sub?: string; href?: string; linkText?: string; children: React.ReactNode }) {
  return (
    <div className="panel td-card">
      <div className="panel-header"><div><h2>{title}</h2>{sub && <span>{sub}</span>}</div>{href && <Link className="text-button" href={href}>{linkText ?? 'Open'} <ChevronRight size={14} /></Link>}</div>
      {children}
    </div>
  )
}

export function TeachingDash({ d }: { d: TeachDash }) {
  const due = d.classes.filter((c) => !c.holiday)
  const unmarked = due.filter((c) => !c.marked)
  const role = d.manager ? (d.online ? 'Online academic manager' : 'Academic manager') : 'Trainer'
  const scope = d.manager ? (d.online ? `Online batches of every branch${d.teaches ? ', and the batches you teach' : ''}` : 'Every batch of the branch') : 'Your batches'
  const requests = d.manager ? d.asks.time + d.asks.complete : d.asks.mineTime + d.asks.mineComplete
  return (
    <section className="td" aria-label="Teaching">
      <div className="td-head"><div><h2>Teaching today</h2><span>{role} · {scope} · {day(d.today)}</span></div></div>

      <div className="td-kpis">
        <Kpi href={d.manager ? '/class-management' : '/my-classes'} icon={ClipboardCheck} label="Classes today" value={`${due.length - unmarked.length} / ${due.length}`} note={due.length ? (unmarked.length ? `${unmarked.length} not marked yet` : 'all marked') : 'no class today'} tone={unmarked.length ? 'amber' : 'green'} />
        <Kpi href="#td-missed" icon={CalendarX2} label="Attendance missed" value={d.missed.length} note="class days of the last 7 days" tone={d.missed.length ? 'red' : 'green'} />
        {d.noBatch && <Kpi href="#td-nobatch" icon={Users} label="Students without a batch" value={d.noBatch.total} note="active, in no running batch" tone={d.noBatch.total ? 'red' : 'green'} />}
        <Kpi href="#td-absent" icon={UserX} label="Absent 3 classes in a row" value={d.absent.length} note="call them today" tone={d.absent.length ? 'red' : 'green'} />
        <Kpi href={d.manager ? '/class-management' : '/my-classes'} icon={FolderCheck} label="Projects to approve" value={d.projects} note="capstones waiting" tone={d.projects ? 'amber' : 'green'} />
        <Kpi href="#td-ready" icon={BadgeCheck} label="Ready for course complete" value={d.ready.length} note="attendance, syllabus, project done" tone={d.ready.length ? 'violet' : 'green'} />
        <Kpi href="/trainer-requests" icon={MessageSquareShare} label={d.manager ? 'Requests from trainers' : 'My requests waiting'} value={requests} note={d.manager ? `${d.asks.time} class time · ${d.asks.complete} course complete` : `${d.asks.mineTime} class time · ${d.asks.mineComplete} course complete`} tone={requests ? 'amber' : 'green'} />
        <Kpi href="/project-help" icon={HandHelping} label="Students asking for help" value={d.help} tone={d.help ? 'amber' : 'green'} />
      </div>

      <div className="td-grid">
        <Card title="Today’s classes" sub={d.manager ? 'Every class meeting today; the trainer marks attendance and the topic' : 'Mark attendance and the topic after each class'} href={d.manager ? '/class-management' : '/my-classes'} linkText={d.manager ? 'Class Management' : 'My Classes'}>
          {!d.classes.length ? <p className="section-hint td-empty">No class today.</p> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Time</th><th>Batch</th>{d.manager && <th>Trainer</th>}<th>Students</th><th>Attendance</th><th /></tr></thead>
              <tbody>{d.classes.map((c) => (
                <tr key={c.id}>
                  <td>{c.time ?? '—'}</td>
                  <td><strong>{c.name}</strong>{c.online && <span className="bb-tag" style={{ marginLeft: 6 }}><Wifi size={11} /> Online</span>}{c.branch && <small style={{ display: 'block' }}>{c.branch}</small>}</td>
                  {d.manager && <td className={c.trainer ? undefined : 'text-amber'}>{c.trainer ?? 'No trainer yet'}{c.mine && <small style={{ display: 'block' }}>You</small>}</td>}
                  <td>{c.students}</td>
                  <td><Status c={c} /></td>
                  <td style={{ textAlign: 'right' }}>{c.mine && !c.holiday && !c.marked
                    ? <Link className="button primary td-btn" href={myBatch(c.id)}>Mark attendance</Link>
                    : <Link className="filter-button td-btn" href={open(c.mine, c.id)}>Open</Link>}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Card>

        {d.trainers && d.trainers.length > 0 && (
          <Card title="Trainers today" sub="Whose classes are still to be marked" href="/trainers" linkText="Trainers">
            <div className="table-scroll"><table>
              <thead><tr><th>Trainer</th><th>Classes</th><th>Marked</th><th>Waiting</th></tr></thead>
              <tbody>{d.trainers.map((t) => (
                <tr key={t.id ?? 'none'}>
                  <td className={t.id ? undefined : 'text-amber'}>{t.name}</td>
                  <td>{t.classes}{t.holidays ? <small> + {t.holidays} holiday</small> : null}</td>
                  <td>{t.marked}</td>
                  <td>{t.classes - t.marked > 0 ? <span className="status-badge status-amber"><span className="status-dot" />{t.classes - t.marked}</span> : <span className="status-badge status-green"><span className="status-dot" />Done</span>}</td>
                </tr>))}</tbody>
            </table></div>
          </Card>
        )}

        <Card title="Attendance not marked" sub="Class days of the last 7 days with no attendance (holidays left out)">
          <div id="td-missed" />
          {!d.missed.length ? <p className="section-hint td-empty">Every class of the last 7 days is marked.</p> : (
            <ul className="td-list">{d.missed.map((m) => (
              <li key={`${m.batchId}${m.day}`}>
                <CalendarClock size={15} className="text-red" />
                <span><strong>{m.batch}</strong><small>{day(m.day)}{d.manager && m.trainer ? ` · ${m.trainer}` : ''}</small></span>
                <Link className="filter-button td-btn" href={open(m.mine, m.batchId, `&day=${m.day}`)}>{m.mine ? 'Mark that day' : 'Open'}</Link>
              </li>))}</ul>
          )}
        </Card>

        {d.noBatch && (
          <Card title="Students without a batch" sub="Active students in no running batch: put them in one (their class time must fit)" href="/batches" linkText="Batches">
            <div id="td-nobatch" />
            {!d.noBatch.total ? <p className="section-hint td-empty">Every active student is in a batch.</p> : (
              <>
                <ul className="td-list">{d.noBatch.rows.map((s) => (
                  <li key={s.id}>
                    <AlertTriangle size={15} className="text-amber" />
                    <span><strong>{s.name}</strong><small>{s.regNo} · {s.course}{s.branch ? ` · ${s.branch}` : ''} · since {day(s.since)}</small></span>
                    <Link className="filter-button td-btn" href="/batches">Add to a batch</Link>
                  </li>))}</ul>
                {d.noBatch.total > d.noBatch.rows.length && <Link className="text-button td-more" href="/students?f.batch=none">All {d.noBatch.total} students without a batch <ChevronRight size={14} /></Link>}
              </>
            )}
          </Card>
        )}

        {d.noTrainer && d.noTrainer.length > 0 && (
          <Card title="Batches without a trainer" sub="Choose a trainer, or ask another branch for one" href="/batches" linkText="Batches">
            <ul className="td-list">{d.noTrainer.map((b) => (
              <li key={b.id}><AlertTriangle size={15} className="text-amber" /><span><strong>{b.name}</strong><small>{b.students} student{b.students === 1 ? '' : 's'}</small></span><Link className="filter-button td-btn" href="/batches">Choose trainer</Link></li>))}</ul>
          </Card>
        )}

        <Card title="Absent 3 classes in a row" sub="Call them before they drop out (leave days do not count)">
          <div id="td-absent" />
          {!d.absent.length ? <p className="section-hint td-empty">Nobody has missed 3 classes in a row.</p> : (
            <ul className="td-list">{d.absent.map((a) => (
              <li key={`${a.registrationId}${a.batchId}`}>
                <UserX size={15} className="text-red" />
                <span><strong>{a.name}</strong><small>{a.regNo} · {a.batch}{d.manager && a.trainer ? ` · ${a.trainer}` : ''} · {a.last ? `last present ${day(a.last)}` : 'not present yet'}</small></span>
                <Link className="filter-button td-btn" href={open(a.mine, a.batchId, '&tab=students')}>Open</Link>
              </li>))}</ul>
          )}
        </Card>

        <Card title="Ready for course complete" sub={d.manager ? 'Attendance, syllabus and project done: the trainer sends Course complete' : 'Attendance, syllabus and project done: press Course complete on the student'}>
          <div id="td-ready" />
          {!d.ready.length ? <p className="section-hint td-empty">No student is ready yet.</p> : (
            <ul className="td-list">{d.ready.map((r) => (
              <li key={r.registrationId}>
                <BadgeCheck size={15} className="text-green" />
                <span><strong>{r.name}</strong><small>{r.regNo} · {r.batch}</small></span>
                <Link className="filter-button td-btn" href={open(r.mine, r.batchId, '&tab=students')}>{r.mine ? 'Course complete' : 'Open'}</Link>
              </li>))}</ul>
          )}
        </Card>
      </div>
    </section>
  )
}
