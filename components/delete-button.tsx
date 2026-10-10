'use client'
// One delete button for every list: the bin icon, then a red "Delete?" to confirm. Deleted things wait 30 days in
// the Recycle Bin (head office can restore them there).
import { useState, useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { useNotify } from '@/components/panel-shell'

export function DeleteButton({ what, run, onDone }: { what: string; run: () => Promise<{ ok: boolean; error?: string }>; onDone?: () => void }) {
  const notify = useNotify()
  const [asking, setAsking] = useState(false)
  const [pending, start] = useTransition()
  if (asking) {
    return (
      <span className="del-confirm" onMouseLeave={() => !pending && setAsking(false)}>
        <button type="button" className="button wl-danger-fill small" disabled={pending} onClick={() => start(async () => {
          const r = await run()
          notify(r.ok ? `${what} deleted — it stays 30 days in the Recycle Bin` : (r as { error: string }).error)
          setAsking(false)
          if (r.ok) onDone?.()
        })}>{pending ? 'Deleting…' : 'Delete?'}</button>
        <button type="button" className="filter-button" disabled={pending} onClick={() => setAsking(false)}>No</button>
      </span>
    )
  }
  return <button type="button" className="filter-button icon-only del-btn" title={`Delete ${what}`} aria-label={`Delete ${what}`} onClick={() => setAsking(true)}><Trash2 size={14} /></button>
}
