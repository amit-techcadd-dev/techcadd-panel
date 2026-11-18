'use client'
import { Users } from 'lucide-react'

/**
 * "Group of students" on a lead or random call: a Yes/No toggle, and when Yes, how many students.
 * size is the text in the box ('' = not typed yet); null = not a group.
 */
export function GroupToggle({ size, onChange }: { size: string | null; onChange: (size: string | null) => void }) {
  const on = size !== null
  const choice = (label: string, active: boolean, pick: () => void) => <button type="button" className={active ? 'on' : ''} aria-pressed={active} onClick={pick}>{label}</button>
  return (
    <div className="lead-q" style={{ gridColumn: '1 / -1' }}>
      <span>Group of students?</span>
      <div className="seg">{choice('Yes', on, () => onChange(size ?? ''))}{choice('No', !on, () => onChange(null))}</div>
      {on && (
        <label style={{ marginTop: 8 }}>Number of students<span className="required-mark">*</span>
          <input type="number" required min={2} max={1000} step={1} autoFocus value={size} onChange={(e) => onChange(e.target.value)} placeholder="e.g. 5" />
        </label>
      )}
    </div>
  )
}

/** The size to save: a number when it is a group, null when it is not. */
export const groupSizeOf = (size: string | null) => (size === null || size.trim() === '' ? null : Math.round(Number(size)))

/** "Group · 5" badge for lists and details; nothing for one person. */
export function GroupChip({ n }: { n: number | null | undefined }) {
  if (!n) return null
  return <small className="status-badge status-blue" title={`A group of ${n} students`} style={{ display: 'inline-flex', gap: 4, marginTop: 4 }}><Users size={11} /> Group · {n}</small>
}
