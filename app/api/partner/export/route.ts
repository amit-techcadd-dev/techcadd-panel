import { getActor } from '@/lib/auth/current'
import { toCsv, toPdf, toXlsx, type Column, type Sheet } from '@/lib/export/formats'
import { todayIST } from '@/lib/ist'
import { partnerPortal } from '@/modules/b2b/service'

export const dynamic = 'force-dynamic'
const TYPES = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv; charset=utf-8', pdf: 'application/pdf' } as const
const T = (label: string): Column => ({ label }), M = (label: string): Column => ({ label, kind: 'money' }), D = (label: string): Column => ({ label, kind: 'date' }), DT = (label: string): Column => ({ label, kind: 'datetime' }), N = (label: string): Column => ({ label, kind: 'number' })

// The partner downloads their own lists: ?list=leads|students|payouts&format=xlsx|csv|pdf (only their rows: partnerPortal).
export async function GET(req: Request) {
  const { session } = await getActor()
  if (session.role !== 'b2b_partner') return new Response('Not allowed', { status: 403 })
  const url = new URL(req.url)
  const list = url.searchParams.get('list'), format = url.searchParams.get('format') as keyof typeof TYPES
  if (!(format in TYPES)) return new Response('Unknown format', { status: 400 })
  const d = await partnerPortal(session.userId)
  if (!d) return new Response('Your partner account is switched off', { status: 403 })
  const sub = `${d.partner.businessName} · ${d.partner.pct}% commission`
  let sheet: Sheet
  if (list === 'leads') {
    sheet = { title: 'My leads', subtitle: sub, columns: [DT('Sent'), T('Name'), T('Phone'), T('E-mail'), T('Course'), T('Location'), N('Commission %'), T('Branch'), T('Status'), D('Next follow-up'), T('Registration no.'), T('Note')],
      rows: d.leads.map((l) => [l.createdAt, l.name, l.phone, l.email, l.course, l.location, l.pct, l.branch ?? (l.rejected ? '' : 'Being sent to a branch'), l.regNo ? 'Registered' : l.status ? l.status.replace('_', ' ') : '', l.regNo ? null : l.nextFollowUp, l.regNo, l.rejected]) }
  } else if (list === 'students') {
    sheet = { title: 'My students', subtitle: sub, columns: [T('Registration no.'), T('Student'), T('Course'), T('Branch'), D('Joined'), T('Status'), M('Fee'), M('Paid'), M('Pending'), N('Commission %'), M('My income'), M('Expected')],
      rows: d.students.map((s) => [s.regNo, s.name, s.course, s.branch, s.enrolled, s.status.replace('_', ' '), s.fee, s.paid, s.pending, s.pct, s.earned, s.expected]) }
  } else if (list === 'payouts') {
    sheet = { title: 'My payouts', subtitle: sub, columns: [D('Paid on'), T('For month'), M('Amount'), T('How'), T('Transaction no.'), T('Note')],
      rows: d.payouts.map((p) => [p.paidOn, p.forMonth, p.amount, p.mode, p.txnRef, p.note]) }
  } else return new Response('Unknown list', { status: 400 })
  const body = format === 'xlsx' ? toXlsx(sheet) : format === 'csv' ? toCsv(sheet) : await toPdf(sheet)
  const name = `${sheet.title.replace(/\W+/g, '-')}-${todayIST()}.${format}`
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store' } })
}
