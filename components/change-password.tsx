'use client'

import { useState, useTransition } from 'react'
import { changePasswordAction } from '@/app/actions'
import { logoutAction } from '@/app/login/actions'

const HINT = 'At least 10 characters, with a letter and a number.'

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const [error, setError] = useState('')
  const [ok, setOk] = useState(false)
  const [pending, start] = useTransition()
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    const next = String(fd.get('next') ?? '')
    if (next !== String(fd.get('confirm') ?? '')) return setError('The two new passwords do not match')
    start(async () => {
      const r = await changePasswordAction(String(fd.get('current') ?? ''), next)
      if (!r.ok) return setError(r.error)
      setError(''); setOk(true); form.reset(); onDone?.()
    })
  }
  return (
    <form onSubmit={submit}>
      <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
        <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>New password<input name="next" type="password" autoComplete="new-password" required minLength={10} /></label>
        <label>Repeat new password<input name="confirm" type="password" autoComplete="new-password" required minLength={10} /></label>
      </div>
      <p className="section-hint" style={{ margin: '10px 0 0' }}>{HINT}</p>
      {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 10 }}>{error}</p>}
      {ok && <p role="status" style={{ color: '#15803d', fontSize: 12, marginTop: 10 }}>Password changed.</p>}
      <div className="modal-actions"><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Change password'}</button></div>
    </form>
  )
}

/** Full page shown instead of the app when an account must choose its own password first. */
export function ForcedChangeScreen({ name }: { name: string }) {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: '#f5f7fa' }}>
      <div className="modal-card" style={{ width: 'min(420px,100%)' }}>
        <div className="modal-head"><div><p className="eyebrow">Techcadd Institute ERP</p><h2>Set a new password</h2></div></div>
        <p className="section-hint" style={{ margin: '-6px 0 14px' }}>Welcome, {name.split(' ')[0]}. The password you signed in with was temporary. Choose your own to continue.</p>
        <ChangePasswordForm onDone={() => window.location.reload()} />
        <form action={logoutAction} style={{ marginTop: 8 }}><button className="filter-button" type="submit">Sign out</button></form>
      </div>
    </main>
  )
}
