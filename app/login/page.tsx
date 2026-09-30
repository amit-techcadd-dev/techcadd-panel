'use client'
import { useActionState } from 'react'
import { loginAction } from './actions'

export default function LoginPage() {
  const [state, action, pending] = useActionState(loginAction, undefined)
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: '#f5f7fa' }}>
      <form action={action} className="modal-card" style={{ width: 'min(380px,100%)' }}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">Techcadd Institute ERP</p>
            <h2>Sign in</h2>
          </div>
        </div>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <label>Email<input name="email" type="email" autoComplete="username" required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        </div>
        {state?.error && <p role="alert" style={{ color: '#dc2626', fontSize: 11, marginTop: 12 }}>{state.error}</p>}
        <div className="modal-actions">
          <button className="button primary" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
        </div>
      </form>
    </main>
  )
}
