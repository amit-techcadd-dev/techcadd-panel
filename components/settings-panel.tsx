'use client'

import { useState, useTransition } from 'react'
import { addLeadCategoryAction, updateLeadCategoryAction, updateRuleAction } from '@/app/actions'
import { ChangePasswordForm } from '@/components/change-password'
import type { LeadCategoryRow } from '@/modules/catalog/service'
import type { RuleRow } from '@/modules/settings/service'

export function SettingsPanel({ rules, canEdit, categories, canEditCategories, notify }: { rules: RuleRow[]; canEdit: boolean; categories: LeadCategoryRow[]; canEditCategories: boolean; notify: (m: string) => void }) {
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(rules.map((r) => [r.key, String(r.value)])))
  const [pending, start] = useTransition()
  const [newCat, setNewCat] = useState('')
  const addCategory = () => start(async () => {
    const res = await addLeadCategoryAction(newCat)
    if (res.ok) setNewCat('')
    notify(res.ok ? 'Lead category added' : res.error)
  })
  return (
    <section className="page-container table-page">
      <div className="page-heading"><div><p className="eyebrow">Administration / Settings</p><h1>Business rules</h1><p className="subheading">These rules apply to every branch. The system reads them each time — change here, not in code.</p></div></div>
      <div className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead><tr><th>Rule</th><th style={{ width: 160 }}>Value</th><th style={{ width: 100 }} /></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.key}>
                  <td>{r.label}</td>
                  <td><input type="number" min={r.min} max={r.max} disabled={!canEdit} value={vals[r.key]} onChange={(e) => setVals((v) => ({ ...v, [r.key]: e.target.value }))} style={{ width: 90, height: 32, padding: '0 8px', border: '1px solid #e1e7ee', borderRadius: 6 }} /></td>
                  <td>{canEdit && String(r.value) !== vals[r.key] && <button className="filter-button" disabled={pending} onClick={() => start(async () => { const res = await updateRuleAction(r.key, Number(vals[r.key])); notify(res.ok ? 'Rule updated' : res.error) })}>Save</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="panel table-panel" style={{ marginTop: 16 }}>
        <div className="panel-header" style={{ padding: '18px 18px 0' }}><div><h2>Lead categories</h2><span>The categories staff can pick on random calls, leads and visited enquiries.</span></div></div>
        {canEditCategories && (
          <form style={{ display: 'flex', gap: 8, padding: '14px 18px 0' }} onSubmit={(e) => { e.preventDefault(); addCategory() }}>
            <input value={newCat} maxLength={60} onChange={(e) => setNewCat(e.target.value)} placeholder="New category name" aria-label="New lead category" style={{ flex: '0 1 280px', height: 36, padding: '0 12px', border: '1px solid #e1e7ee', borderRadius: 10 }} />
            <button className="button primary" disabled={pending || newCat.trim().length < 2}>Add category</button>
          </form>
        )}
        <div className="table-scroll">
          <table>
            <thead><tr><th>Category</th><th style={{ width: 140 }}>Status</th><th style={{ width: 120 }} /></tr></thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td><span className={`status-badge ${c.isActive ? 'status-green' : 'status-slate'}`}><span className="status-dot" />{c.isActive ? 'In use' : 'Switched off'}</span></td>
                  <td>{canEditCategories && <button className="filter-button" disabled={pending} onClick={() => start(async () => { const res = await updateLeadCategoryAction({ id: c.id, isActive: !c.isActive }); notify(res.ok ? (c.isActive ? 'Category switched off' : 'Category switched on') : res.error) })}>{c.isActive ? 'Switch off' : 'Switch on'}</button>}</td>
                </tr>
              ))}
              {!categories.length && <tr><td colSpan={3} style={{ textAlign: 'center', padding: 24, color: '#8b98aa' }}>{canEditCategories ? 'No lead categories yet. Add the first one above.' : 'No lead categories yet. Head office adds them.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="panel" style={{ padding: 18, marginTop: 16, maxWidth: 420 }}>
        <div className="panel-header"><div><h2>My account</h2><span>Change your password</span></div></div>
        <ChangePasswordForm />
      </div>
    </section>
  )
}
