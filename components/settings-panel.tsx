'use client'

import { useState, useTransition } from 'react'
import { updateRuleAction } from '@/app/actions'
import { ChangePasswordForm } from '@/components/change-password'
import type { RuleRow } from '@/modules/settings/service'

export function SettingsPanel({ rules, canEdit, notify }: { rules: RuleRow[]; canEdit: boolean; notify: (m: string) => void }) {
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(rules.map((r) => [r.key, String(r.value)])))
  const [pending, start] = useTransition()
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
      <div className="panel" style={{ padding: 18, marginTop: 16, maxWidth: 420 }}>
        <div className="panel-header"><div><h2>My account</h2><span>Change your password</span></div></div>
        <ChangePasswordForm withCode />
      </div>
    </section>
  )
}
