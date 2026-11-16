'use client'
// The pieces of a table whose rows can be ticked for a bulk action (components/use-selection.ts): the header box that
// ticks the whole page, each row's box, and the bar that shows how many are ticked with the actions for them.
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Err, Modal } from '@/components/modal'
import type { Selection } from '@/components/use-selection'

/** The header cell: ticks every row on this page (or none). */
export function SelectAllTh({ sel, label = 'Select all on this page' }: { sel: Pick<Selection, 'all' | 'some' | 'toggleAll'>; label?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = sel.some }, [sel.some])
  return <th className="select-cell"><input ref={ref} type="checkbox" checked={sel.all} onChange={sel.toggleAll} aria-label={label} title={label} /></th>
}

/** A row's cell: its own box (none when this row cannot take any of the bulk actions). */
export function SelectTd({ sel, id, label, disabled }: { sel: Pick<Selection, 'isOn' | 'toggle'>; id: string; label: string; disabled?: boolean }) {
  return <td className="select-cell">{!disabled && <input type="checkbox" checked={sel.isOn(id)} onChange={() => sel.toggle(id)} aria-label={`Select ${label}`} />}</td>
}

/** Shown while rows are ticked: the count, the actions, and Clear. */
export function BulkBar({ sel, noun = 'selected', busy, children }: { sel: Pick<Selection, 'count' | 'clear'>; noun?: string; busy?: boolean; children: React.ReactNode }) {
  if (!sel.count) return null
  return (
    <div className="bulk-bar" role="region" aria-label="Bulk actions" aria-busy={busy || undefined}>
      <strong>{sel.count} {noun}</strong>
      <div className="bulk-bar-actions">{children}</div>
      <button type="button" className="bulk-bar-clear" onClick={sel.clear} disabled={busy} title="Untick all"><X size={14} /> Clear</button>
    </div>
  )
}

/**
 * The confirm before a bulk action, inside the page. `children`: extra fields (a status to pick, say). `reason`: asks a
 * reason ("required" when it must be filled). onConfirm returns an error to show, or nothing when it is done.
 */
export function BulkConfirm({ title, text, reason, reasonLabel = 'Reason / note', confirmLabel, danger, children, onClose, onConfirm }: {
  title: string; text: React.ReactNode; reason?: 'optional' | 'required'; reasonLabel?: string; confirmLabel: string; danger?: boolean
  children?: React.ReactNode; onClose: () => void; onConfirm: (reason: string) => Promise<string | void>
}) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const missing = reason === 'required' && note.trim().length < 3
  const go = async () => {
    setPending(true); setError('')
    const err = await onConfirm(note.trim())
    setPending(false)
    if (err) setError(err)
  }
  return (
    <Modal title={title} onClose={onClose}>
      <p className="section-hint" style={{ margin: 0, fontSize: 13, whiteSpace: 'normal' }}>{text}</p>
      {children}
      {reason && <label className="full-label">{reasonLabel}{reason === 'required' && <span className="required-mark">*</span>}
        <textarea value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>}
      <Err msg={error} />
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button type="button" className={`button ${danger ? 'danger' : 'primary'}`} disabled={pending || missing} onClick={go}>{pending ? 'Working…' : confirmLabel}</button>
      </div>
    </Modal>
  )
}
