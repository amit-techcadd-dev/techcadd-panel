import { getActor } from '@/lib/auth/current'
import { attendanceSheet, contactOf } from '@/modules/campus/service'

export const dynamic = 'force-dynamic'

// A cell a spreadsheet cannot run as a formula.
const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`

// The attendance sheet of a booking's seminar: for staff with the tick, and a contact of its college.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { actor, session } = await getActor()
  const contact = session.role === 'campus_contact' ? await contactOf(session.userId) : null
  const s = await attendanceSheet({ actor, contact }, id).catch(() => null)
  if (!s) return new Response('Not found', { status: 404 })
  const csv = [['Name', 'College / company', 'Quiz score', 'Passed', 'Certificate no.', 'Signed up'], ...s.rows].map((r) => r.map(cell).join(',')).join('\r\n')
  return new Response(`﻿${csv}`, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="attendance-${s.bookingNo}.csv"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } })
}
