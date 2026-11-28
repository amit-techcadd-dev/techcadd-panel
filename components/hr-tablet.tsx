'use client'
// The branch tablet gate: face check-in and face enrolment work only on a tablet head office has approved. The
// tablet's key lives in this browser's httpOnly cookie (older tablets: localStorage, passed along and moved into the
// cookie); the server keeps only its hash. Not registered: name it and ask (or use the public /tablet link); waiting:
// shows its code (head office accepts it in Employees → Face tablets) and checks again every 15 seconds.
import { useEffect, useState } from 'react'
import { Loader2, LogOut, ShieldAlert, ShieldCheck, Tablet } from 'lucide-react'
import { logoutAction } from '@/app/login/actions'
import { deviceStatusAction, requestDeviceAction } from '@/app/hr-face-actions'

const KEY = 'techcadd.tablet'
export const tabletSecret = () => { try { return localStorage.getItem(KEY) } catch { return null } }

type St = { status: 'loading' } | { status: 'none' } | { status: 'pending' | 'approved' | 'revoked'; code: string; name: string; otherBranch: boolean } | { status: 'error'; message: string }

export function TabletGate({ dark, children }: { dark?: boolean; children: (secret: string) => React.ReactNode }) {
  const [st, setSt] = useState<St>({ status: 'loading' })
  const [name, setName] = useState('Reception tablet')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const check = async () => {
    const r = await deviceStatusAction(tabletSecret())
    setSt(r.ok ? (r.data as St) : { status: 'error', message: r.error })
  }
  useEffect(() => { void check() }, [])
  useEffect(() => {
    if (st.status !== 'pending') return
    const t = setInterval(() => void check(), 15_000)
    return () => clearInterval(t)
  }, [st.status])
  const ask = async () => {
    setBusy(true); setErr('')
    const r = await requestDeviceAction(name)
    setBusy(false)
    if (!r.ok) return setErr(r.error)
    void check()
  }
  if (st.status === 'approved' && !st.otherBranch) return <>{children(tabletSecret() ?? '')}</>

  const box: React.CSSProperties = { maxWidth: 520, margin: '12vh auto', padding: 28, borderRadius: 20, display: 'grid', gap: 12, textAlign: 'center', justifyItems: 'center',
    background: dark ? '#ffffff10' : '#fff', color: dark ? '#fff' : '#0f172a', border: dark ? '1px solid #ffffff30' : '1px solid #e2e8f0', fontFamily: 'system-ui, sans-serif' }
  return (
    <div style={{ minHeight: dark ? '100vh' : undefined, background: dark ? '#0f1437' : undefined, padding: 16 }}>
      <div style={box}>
        {st.status === 'loading' ? <><Loader2 size={40} className="spin" /><p>Checking this tablet…</p></>
          : st.status === 'none' ? <>
            <Tablet size={48} />
            <h2 style={{ margin: 0 }}>Register this tablet</h2>
            <p style={{ margin: 0, opacity: 0.8 }}>Face attendance works only on a branch tablet approved by head office. Name this one and send the request.</p>
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} style={{ fontSize: 18, padding: '10px 12px', borderRadius: 10, border: '1px solid #94a3b8', width: '100%' }} />
            <button type="button" className="button primary" disabled={busy || name.trim().length < 2} onClick={ask}>{busy ? 'Sending…' : 'Ask head office to approve'}</button>
            {err && <p style={{ color: '#f87171', margin: 0 }}>{err}</p>}
          </>
          : st.status === 'pending' ? <>
            <ShieldAlert size={48} color="#f59e0b" />
            <h2 style={{ margin: 0 }}>Waiting for approval</h2>
            <p style={{ margin: 0, fontSize: 18 }}>Tablet code <strong style={{ fontSize: 26, letterSpacing: 2 }}>{st.code}</strong> · {st.name}</p>
            <p style={{ margin: 0, opacity: 0.8 }}>Head office accepts it in Employees → Face tablets. This screen opens by itself once approved.</p>
          </>
          : st.status === 'revoked' ? <>
            <ShieldAlert size={48} color="#ef4444" />
            <h2 style={{ margin: 0 }}>This tablet is switched off</h2>
            <p style={{ margin: 0, opacity: 0.8 }}>Head office switched it off ({st.code}). Ask head office.</p>
          </>
          : st.status === 'approved' ? <>
            <ShieldCheck size={48} />
            <h2 style={{ margin: 0 }}>This tablet belongs to another branch</h2>
            <p style={{ margin: 0, opacity: 0.8 }}>Sign in with this branch’s login on its own tablet.</p>
          </>
          : <><ShieldAlert size={48} color="#ef4444" /><p>{'message' in st ? st.message : 'This tablet cannot be used'}</p></>}
        {st.status !== 'loading' && <form action={logoutAction}><button type="submit" className="button" style={{ marginTop: 6 }}><LogOut size={16} /> Sign out</button></form>}
      </div>
    </div>
  )
}
