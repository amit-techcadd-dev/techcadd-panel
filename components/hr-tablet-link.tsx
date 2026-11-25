'use client'
// The public /tablet page on a branch tablet (signed out): name the tablet, pick its branch and ask head office. Its key
// goes into this browser's cookie (never shown). Waiting: the code to tell head office, checked again every 15
// seconds. Accepted: its login ID; head office gives the password; the tablet signs in with it (only on this tablet).
import { useEffect, useState } from 'react'
import { Loader2, LogIn, ShieldAlert, ShieldCheck, Tablet } from 'lucide-react'
import { requestTabletPublicAction, tabletStatusPublicAction } from '@/app/hr-face-actions'

type St = { status: 'loading' } | { status: 'none' } | { status: 'error'; message: string }
  | { status: 'pending' | 'approved' | 'revoked'; code: string; name: string; branch: string | null; login: string | null }

export function TabletLink({ branches }: { branches: { id: string; name: string }[] }) {
  const [st, setSt] = useState<St>({ status: 'loading' })
  const [name, setName] = useState('Reception tablet')
  const [branchId, setBranchId] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const check = async () => {
    const r = await tabletStatusPublicAction()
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
    const r = await requestTabletPublicAction({ name, branchId })
    setBusy(false)
    if (!r.ok) return setErr(r.error)
    void check()
  }
  const field: React.CSSProperties = { fontSize: 18, padding: '10px 12px', borderRadius: 10, border: '1px solid #94a3b8', width: '100%', background: '#fff', color: '#0f172a' }
  return (
    <main style={{ minHeight: '100vh', background: '#0f1437', color: '#fff', padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 520, margin: '10vh auto', padding: 28, borderRadius: 20, display: 'grid', gap: 14, textAlign: 'center', justifyItems: 'center', background: '#ffffff10', border: '1px solid #ffffff30' }}>
        {st.status === 'loading' ? <><Loader2 size={40} className="spin" /><p>Checking this tablet…</p></>
          : st.status === 'none' ? <>
            <Tablet size={48} />
            <h1 style={{ margin: 0, fontSize: 26 }}>Make this a branch tablet</h1>
            <p style={{ margin: 0, opacity: 0.8 }}>For face attendance and saving faces at a branch. Name this tablet, pick its branch and send the request; head office accepts it and gives you its login.</p>
            <label style={{ display: 'grid', gap: 6, width: '100%', textAlign: 'left' }}>Tablet name
              <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} style={field} /></label>
            <label style={{ display: 'grid', gap: 6, width: '100%', textAlign: 'left' }}>Branch
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} style={field}>
                <option value="">Pick the branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></label>
            <button type="button" className="button primary" disabled={busy || name.trim().length < 2 || !branchId} onClick={ask}>{busy ? 'Sending…' : 'Ask head office'}</button>
            {err && <p role="alert" style={{ color: '#fca5a5', margin: 0 }}>{err}</p>}
          </>
          : st.status === 'pending' ? <>
            <ShieldAlert size={48} color="#f59e0b" />
            <h1 style={{ margin: 0, fontSize: 26 }}>Waiting for head office</h1>
            <p style={{ margin: 0, fontSize: 18 }}>Tablet code <strong style={{ fontSize: 28, letterSpacing: 2 }}>{st.code}</strong></p>
            <p style={{ margin: 0 }}>{st.name}{st.branch ? ` · ${st.branch}` : ''}</p>
            <p style={{ margin: 0, opacity: 0.8 }}>Tell head office this code. They accept it in Employees → Face tablets and get this tablet’s login. This screen changes by itself once accepted.</p>
          </>
          : st.status === 'approved' ? <>
            <ShieldCheck size={48} color="#22c55e" />
            <h1 style={{ margin: 0, fontSize: 26 }}>Accepted</h1>
            <p style={{ margin: 0 }}>{st.name} ({st.code}){st.branch ? ` · ${st.branch}` : ''}</p>
            {st.login ? <p style={{ margin: 0, fontSize: 18 }}>Login ID <strong className="mono" style={{ userSelect: 'all' }}>{st.login}</strong></p> : null}
            <p style={{ margin: 0, opacity: 0.8 }}>Sign in with this login ID and the password head office gives you. The login works only on this tablet; it then shows Attendance and Face save.</p>
            <a className="button primary" href="/login"><LogIn size={16} /> Sign in</a>
          </>
          : st.status === 'revoked' ? <>
            <ShieldAlert size={48} color="#ef4444" />
            <h1 style={{ margin: 0, fontSize: 26 }}>This tablet is switched off</h1>
            <p style={{ margin: 0, opacity: 0.8 }}>Head office switched it off ({st.code}). Ask head office to switch it on again.</p>
          </>
          : <><ShieldAlert size={48} color="#ef4444" /><p>{'message' in st ? st.message : 'This tablet cannot be used'}</p></>}
      </div>
    </main>
  )
}
