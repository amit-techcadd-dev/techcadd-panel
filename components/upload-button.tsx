'use client'
// "Upload" on a page, next to "Export": the Bulk Upload popup for what this page holds (several kinds: a small menu).
// The panel frame says which kinds this person may upload; the button hides when none of the page's kinds is theirs.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { ChevronDown, Upload } from 'lucide-react'
import { KINDS, type Kind } from '@/lib/import/bulk-spec'
import { Wizard } from '@/components/bulk-upload'

export type UploadsInfo = { kinds: Kind[]; isSuper: boolean; branches: { id: string; name: string }[]; actingBranchId: string | null; followUps: { calls: boolean; leads: boolean } }
export const UploadsContext = createContext<UploadsInfo | null>(null)

/** The kinds each list (its Export name) can take in: the Upload button next to that list's Export. */
export const UPLOADS_FOR_LIST: Record<string, Kind[]> = {
  calls: ['calls'], enquiries: ['leads'], leads: ['leads'], 'my-leads': ['leads'], 'enquiry-update': ['leads'],
  registrations: ['registrations', 'student_details'], fees: ['payments', 'discounts'], courses: ['courses', 'course_categories'],
  staff: ['staff'], 'web-leads': ['web_leads'], 'college-leads': ['college_leads'], 'b2b-leads': ['b2b_leads'], transfers: ['transfers'], students: ['student_details', 'batch_members', 'attendance'], expenses: ['expenses'],
}

export function UploadButton({ kinds, label = 'Upload' }: { kinds: Kind[]; label?: string }) {
  const info = useContext(UploadsContext)
  const [menu, setMenu] = useState(false)
  const [open, setOpen] = useState<Kind | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menu])
  const mine = kinds.filter((k) => info?.kinds.includes(k))
  if (!info || !mine.length) return null
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button type="button" className="filter-button" title="Upload many at once from an Excel / CSV sheet" aria-haspopup={mine.length > 1 ? 'menu' : undefined}
        onClick={() => (mine.length === 1 ? setOpen(mine[0]) : setMenu(!menu))}>
        <Upload size={15} /> {label}{mine.length > 1 && <ChevronDown size={13} />}
      </button>
      {menu && (
        <div role="menu" className="upload-menu">
          {mine.map((k) => <button key={k} type="button" role="menuitem" onClick={() => { setMenu(false); setOpen(k) }}><strong>{KINDS[k].label}</strong><small>{KINDS[k].about}</small></button>)}
        </div>
      )}
      {open && <Wizard kind={open} isSuper={info.isSuper} branches={info.branches} actingBranchId={info.actingBranchId}
        followUpsAllowed={open === 'calls' ? info.followUps.calls : open === 'leads' ? info.followUps.leads : false} onClose={() => setOpen(null)} />}
    </div>
  )
}
