'use client'
// Hand cold / unworked enquiries to telecallers, evenly. Super admin: any branch or all; branch head: own branch.
import { useEffect, useState, useTransition } from 'react'
import { distributeLeadsAction, leadPoolAction } from '@/app/actions'
import type { Telecaller } from '@/modules/leads/service'

const STATUS_LABEL = { new: 'New', contacted: 'Contacted', follow_up: 'Follow-up', not_joined: 'Not joined', dead: 'Dead (re-try)' } as const
type St = keyof typeof STATUS_LABEL

export function LeadDistribution({ telecallers, branches, isSuper, notify }: {
  telecallers: Telecaller[]; branches: { id: string; code: string; name: string }[]; isSuper: boolean; notify: (m: string) => void
}) {
  const [branchId, setBranchId] = useState('')
  const [statuses, setStatuses] = useState<St[]>(['new', 'follow_up', 'not_joined'])
  const [unassignedOnly, setUnassignedOnly] = useState(true)
  const [olderThanDays, setOlderThanDays] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [perPerson, setPerPerson] = useState(25)
  const [pool, setPool] = useState<{ available: number; byBranch: { code: string; n: number }[] } | null>(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ total: number; result: { name: string; assigned: number }[] } | null>(null)
  const [pending, start] = useTransition()
  const filters = { branchId: branchId || null, statuses, unassignedOnly, olderThanDays }

  useEffect(() => {
    let live = true
    leadPoolAction(filters).then((r) => { if (!live) return; if (r.ok) { setPool(r.data!); setError('') } else setError(r.error) })
    return () => { live = false }
  }, [branchId, statuses.join(), unassignedOnly, olderThanDays, result]) // eslint-disable-line react-hooks/exhaustive-deps

  const willAssign = Math.min(pool?.available ?? 0, perPerson * picked.length)
  return (
    <section className="page-container table-page">
      <div className="page-heading">
        <div><p className="eyebrow">Admissions / Lead distribution</p><h1>Lead distribution</h1>
          <p className="subheading">Spread cold or unworked enquiries over telecallers, oldest first. Each person sees them under “My Leads”, from any branch.</p></div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
        <div className="panel">
          <h2 style={{ fontSize: 13, margin: '0 0 12px' }}>1. Which leads</h2>
          <div className="form-grid">
            {isSuper && <label>Branch<select value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Lead branch"><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>}
            <label>Untouched for at least (days)<input type="number" min={0} value={olderThanDays} onChange={(e) => setOlderThanDays(Math.max(0, Number(e.target.value) || 0))} aria-label="Untouched days" /></label>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '12px 0' }}>
            {(Object.keys(STATUS_LABEL) as St[]).map((s) => (
              <label key={s} style={{ display: 'flex', gap: 5, fontSize: 11, alignItems: 'center' }}><input type="checkbox" checked={statuses.includes(s)} onChange={(e) => setStatuses(e.target.checked ? [...statuses, s] : statuses.filter((x) => x !== s))} />{STATUS_LABEL[s]}</label>
            ))}
          </div>
          <label style={{ display: 'flex', gap: 6, fontSize: 11, alignItems: 'center' }}><input type="checkbox" checked={unassignedOnly} onChange={(e) => setUnassignedOnly(e.target.checked)} />Only leads nobody is working yet (untick to re-distribute)</label>
          <p style={{ fontSize: 12, marginTop: 12 }}><strong>{pool?.available ?? '…'}</strong> leads match{pool && pool.byBranch.length > 1 ? `: ${pool.byBranch.map((b) => `${b.code} ${b.n}`).join(', ')}` : ''}.</p>
        </div>
        <div className="panel">
          <h2 style={{ fontSize: 13, margin: '0 0 12px' }}>2. To whom</h2>
          {telecallers.length === 0 ? <p style={{ fontSize: 11, color: '#8b98aa' }}>Nobody can work leads yet. Give someone the Telecaller role (Users &amp; Staff).</p> : (
            <div style={{ display: 'grid', gap: 6 }}>
              {telecallers.map((t) => (
                <label key={t.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 11 }}>
                  <input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id))} aria-label={`Telecaller ${t.name}`} />
                  <span style={{ flex: 1 }}><strong>{t.name}</strong> <span style={{ color: '#8b98aa' }}>{t.branchCode ?? 'Head office'}</span></span>
                  <span style={{ color: '#58677c' }}>{t.openLeads} open</span>
                </label>
              ))}
            </div>
          )}
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Max leads per person<input type="number" min={1} max={500} value={perPerson} onChange={(e) => setPerPerson(Math.min(500, Math.max(1, Number(e.target.value) || 1)))} aria-label="Max leads per person" /></label>
          </div>
          {error && <p role="alert" style={{ color: '#dc2626', fontSize: 11 }}>{error}</p>}
          <div className="modal-actions">
            <button className="button primary" disabled={pending || !picked.length || !willAssign} onClick={() => start(async () => {
              const r = await distributeLeadsAction({ ...filters, telecallerIds: picked, perPerson })
              if (!r.ok) return setError(r.error)
              setResult(r.data!); setError(''); notify(`${r.data!.total} leads assigned`)
            })}>{pending ? 'Assigning…' : `Assign ${willAssign} lead${willAssign === 1 ? '' : 's'}`}</button>
          </div>
          {result && <p role="status" style={{ fontSize: 11, marginTop: 8 }}>Assigned {result.total}: {result.result.map((x) => `${x.name} ${x.assigned}`).join(' · ')}</p>}
        </div>
      </div>
    </section>
  )
}
