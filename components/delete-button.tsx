'use client'
// One delete button for every list: the bin icon, then a popup to confirm. Everything deleted waits 30 days in the
// Recycle Bin (whoever deleted it sees it there, with the days left; head office can restore it or delete it for good).
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { ConfirmDelete } from '@/components/modal'
import { useNotify } from '@/components/panel-shell'

/** `label` shows the word next to the icon (a button among others, e.g. in a details popup) instead of the icon alone;
 * `word` changes that word (e.g. Remove); `text` / `done` replace the popup's and the notice's wording for things that
 * do not go to the Recycle Bin (a role, a file, a student taken out of a batch). */
export function DeleteButton({ what, run, onDone, label, word, text, done, icon, askReason }: { what: string; run: (reason: string) => Promise<{ ok: boolean; error?: string }>; onDone?: () => void; label?: boolean; word?: string; text?: string; done?: string; icon?: React.ReactNode; askReason?: boolean }) {
  const notify = useNotify()
  const [asking, setAsking] = useState(false)
  return (
    <>
      {label
        ? <button type="button" className="button secondary del-btn" onClick={() => setAsking(true)}>{icon ?? <Trash2 size={15} />} {word ?? 'Delete'}</button>
        : <button type="button" className="filter-button icon-only del-btn" title={`${word ?? 'Delete'} ${what}`} aria-label={`${word ?? 'Delete'} ${what}`} onClick={() => setAsking(true)}>{icon ?? <Trash2 size={14} />}</button>}
      {asking && <ConfirmDelete title={`${word ?? 'Delete'} ${what}?`} text={text ?? `${what} will be removed from every list. It stays 30 days in the Recycle Bin (you can see it there); head office can restore it until then.`}
        onClose={() => setAsking(false)} askReason={askReason}
        onConfirm={async (reason) => {
          const r = await run(reason)
          if (!r.ok) return r.error ?? 'Could not delete'
          setAsking(false)
          notify(done ?? `${what} deleted — it stays 30 days in the Recycle Bin`)
          onDone?.()
        }} />}
    </>
  )
}
