'use client'
// Shown to a branch manager whose branch has no mail server of its own yet: once per sign-in (until "Later"), on any
// page but Settings. Setting it up makes the branch's student and staff mail go out from the branch's own mailbox.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Mail } from 'lucide-react'
import { Modal } from '@/components/modal'

const KEY = 'branch-email-prompt'

export function BranchEmailPrompt({ branchName }: { branchName: string }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    try { if (sessionStorage.getItem(KEY)) return } catch { /* storage blocked: still ask */ }
    setOpen(true)
  }, [])
  const later = () => { setOpen(false); try { sessionStorage.setItem(KEY, '1') } catch { /* ignore */ } }
  if (!open || pathname.startsWith('/settings')) return null
  return (
    <Modal title="Set up your branch e-mail" onClose={later}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Mail size={22} style={{ flexShrink: 0, marginTop: 2 }} />
        <div className="section-hint" style={{ margin: 0, fontSize: 13 }}>
          <p style={{ margin: '0 0 8px' }}><b>{branchName}</b> does not have its own mail server yet, so its e-mails (student logins, staff logins, fee reminders) go out from head office’s mailbox.</p>
          <p style={{ margin: 0 }}>Add the branch’s SMTP details (Gmail, Outlook, Zoho, Hostinger…) and they will be sent from your branch’s address instead.</p>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={later}>Later</button>
        <Link href="/settings?tab=branch-email" className="button primary" onClick={later}>Set up now</Link>
      </div>
    </Modal>
  )
}
