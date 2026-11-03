// Where a booking stands, the same on both sides: the steps from request to completed, or how it closed.
import { Check, X } from 'lucide-react'
import type { BookingStatus } from '@/lib/db/schema/campus'

const STEPS = ['Requested', 'Under review', 'Approved', 'Confirmed', 'Completed']
const AT: Partial<Record<BookingStatus, number>> = { draft: -1, submitted: 0, under_review: 1, approved: 2, confirmed: 3, reschedule_requested: 3, completed: 4 }

export function BookingTrack({ status }: { status: BookingStatus }) {
  if (status === 'cancelled' || status === 'rejected') {
    return <p className="cc-track-closed"><X size={15} aria-hidden />{status === 'cancelled' ? 'This booking was cancelled.' : 'This booking was not accepted.'}</p>
  }
  const at = AT[status] ?? 0
  return (
    <ol className="cc-track" aria-label="Where this booking stands">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at || status === 'completed' ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
          <i>{i < at || status === 'completed' ? <Check size={12} aria-hidden /> : i + 1}</i><span>{s}</span>
        </li>
      ))}
    </ol>
  )
}
