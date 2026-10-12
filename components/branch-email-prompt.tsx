'use client'
// Shown to a branch manager whose branch has no mail server of its own yet, on every page but Settings, until it is
// set up: "Later" only closes it until the next page. Setting it up makes the branch's student and staff mail go out
// from the branch's own mailbox.
import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Mail } from 'lucide-react'
import { Modal } from '@/components/modal'

export function BranchEmailPrompt({ branchName }: { branchName: string }) {
  const pathname = usePathname()
  const [closedOn, setClosedOn] = useState<string | null>(null)
  if (closedOn === pathname || pathname.startsWith('/settings')) return null
  const later = () => setClosedOn(pathname)
  return (
    <Modal title="Set up your branch e-mail" onClose={later}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Mail size={22} style={{ flexShrink: 0, marginTop: 2 }} />
        <div className="section-hint" style={{ margin: 0, fontSize: 13 }}>
          <p style={{ margin: '0 0 8px' }}><b>{branchName}</b> does not have its own mail server yet, so its e-mails (student logins, staff logins, fee reminders) go out from head office’s mailbox.</p>
          <p style={{ margin: 0 }}>Add the branch’s SMTP details (Gmail, Outlook, Zoho, Hostinger…) and they will be sent from your branch’s address instead. This reminder comes back until it is set up.</p>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={later}>Later</button>
        <Link href="/settings?tab=branch-email" className="button primary">Set up now</Link>
      </div>
    </Modal>
  )
}
