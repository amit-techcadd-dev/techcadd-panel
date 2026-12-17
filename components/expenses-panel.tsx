'use client'
// Expenses: money going out of a branch, by category and branch, each with its remark and proof (bills, receipts);
// next to the fees collected in the same period, the net profit. The period and filters are kept in the address.
import { useRef, useState, useTransition } from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle, FileText, ImageIcon, Paperclip, Pencil, Plus, Settings2, Target, Trash2, X } from 'lucide-react'
import {
  createExpenseAction, deleteExpenseAction, deleteExpenseFileAction, saveBudgetsAction, saveExpenseCategoryAction, setExpenseCategoryActiveAction, updateExpenseAction,
} from '@/app/expense-actions'
import type { BudgetRow } from '@/modules/expenses/budgets'
import { DateInput } from '@/components/date-input'
import { DeleteButton } from '@/components/delete-button'
import { ExportButton } from '@/components/export-button'
import { UploadButton } from '@/components/upload-button'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { Pager } from '@/components/pager'
import { storeSize } from '@/components/use-paged-list'
import { useNotify } from '@/components/panel-shell'
import { inr, ProfitBars, ProfitLegend } from '@/components/profit-bars'
import { Stat } from '@/components/summary-cards'
import type { ExpenseCategory, ExpenseReport, ExpenseRow } from '@/modules/expenses/service'
import { dateFormat } from '@/lib/date-format'

const fmtDMY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
const fmtMmmmY = dateFormat({ month: 'long', year: 'numeric' })

const MAX_MB = 5
const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const fmtLong = (k: string) => fmtDMY(new Date(`${k}T00:00:00`))
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function presets(today: string): [string, string, string][] {
  const t = new Date(`${today}T00:00:00`)
  const add = (n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return iso(d) }
  return [
    ['Today', today, today], ['This week', add(-((t.getDay() + 6) % 7)), today], ['This month', iso(new Date(t.getFullYear(), t.getMonth(), 1)), today],
    ['Last month', iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))],
    ['Last 3 months', iso(new Date(t.getFullYear(), t.getMonth() - 2, 1)), today], ['This year', iso(new Date(t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1, 3, 1)), today],
  ]
}

type Can = { create: boolean; update: boolean; delete: boolean; categories: boolean; budget: boolean; collection: boolean }
type Opt = { id: string; name: string }

export function ExpensesPanel({ report: r, budgets, allBudgets, month, today, branchId, categoryId, q, categories, paymentModes, branches, isSuper, me, actingBranchId, can }: {
  report: ExpenseReport; today: string; branchId: string; categoryId: string; q: string
  /** this month's budgets in scope, and what was spent against them */
  budgets: BudgetRow[]; allBudgets: BudgetRow[]; month: string
  categories: ExpenseCategory[]; paymentModes: { id: string; value: string }[]
  /** head office only: the branches to narrow to and to enter expenses for. Empty for branch staff. */
  branches: Opt[]; isSuper: boolean; me: string; actingBranchId: string | null; can: Can
}) {
  const router = useNavRouter()
  const notify = useNotify()
  const path = usePathname()
  const go = (patch: Partial<{ from: string; to: string; branch: string; category: string; q: string; page: string; size: string }>) => {
    // a new period, filter or search starts at the first page; the rows per page stay
    const v = { from: r.from, to: r.to, branch: isSuper ? branchId || 'all' : '', category: categoryId, q, size: String(r.size), ...('page' in patch ? {} : { page: '' }), ...patch }
    router.push(`${path}?${new URLSearchParams(Object.entries(v).filter(([, x]) => x))}`)
  }
  const [search, setSearch] = useState(q)
  const [editing, setEditing] = useState<{ row: ExpenseRow | null } | null>(null)
  const [cats, setCats] = useState(false)
  const [setting, setSetting] = useState(false)
  const over = budgets.filter((b) => b.state === 'over'), near = budgets.filter((b) => b.state === 'near')
  const monthName = fmtMmmmY(new Date(`${month}-01T00:00:00`))
  const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`
  const ps = presets(today)
  const active = ps.find(([, f, t]) => f === r.from && t === r.to)?.[0]
  const single = r.from === r.to
  const multiBranch = isSuper && !branchId
  const filtered = !!(categoryId || q)
  const mayFiles = (x: ExpenseRow) => can.update || (can.create && x.createdById === me)
  const title = single ? fmtLong(r.from) : `${fmtLong(r.from)} to ${fmtLong(r.to)}`

  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Reports / Expenses</p>
          <h1>Expenses</h1>
          <p className="subheading">{title}{isSuper ? ` · ${branches.find((b) => b.id === branchId)?.name ?? 'All branches and head office'}` : ''}. Money going out, each with a remark and its proof; collections minus expenses = net profit.</p>
        </div>
        <div className="row-actions">
          {can.categories && <button type="button" className="filter-button" onClick={() => setCats(true)}><Settings2 size={15} /> Categories</button>}
          {can.budget && <button type="button" className="filter-button" onClick={() => setSetting(true)}><Target size={15} /> Budgets</button>}
          <UploadButton kinds={['expenses']} />
          <ExportButton list="expenses" query={{ from: r.from, to: r.to, q, f: { branch: branchId, category: categoryId } }} />
          {can.create && <button type="button" className="button primary" onClick={() => setEditing({ row: null })}><Plus size={16} /> Add expense</button>}
        </div>
      </div>

      {/* budget alerts: past the monthly budget, or at 80% of it */}
      {(over.length > 0 || near.length > 0) && (
        <div className={`panel budget-alert ${over.length ? 'over' : 'near'}`} role="alert">
          <AlertTriangle size={18} />
          <div>
            <strong>{over.length ? `${many(over.length, 'category is', 'categories are')} over budget in ${monthName}` : `${many(near.length, 'category is', 'categories are')} close to budget in ${monthName}`}{over.length && near.length ? ` · ${near.length} more close to it` : ''}</strong>
            <span>{[...over, ...near].slice(0, 6).map((b) => `${b.category}${isSuper ? ` (${b.branch})` : ''}: ${inr(b.spent)} of ${inr(b.budget)} · ${b.pct}%`).join(' · ')}</span>
          </div>
        </div>
      )}

      <div className="panel col-filters">
        <div className="col-presets" role="group" aria-label="Period">
          {ps.map(([label, f, t]) => <button key={label} type="button" className={active === label ? 'on' : ''} onClick={() => go({ from: f, to: t })}>{label}</button>)}
        </div>
        <div className="col-controls">
          <label>From<DateInput type="date" value={r.from} max={today} onChange={(e) => e.target.value && go({ from: e.target.value, to: e.target.value > r.to ? e.target.value : r.to })} /></label>
          <label>To<DateInput type="date" value={r.to} min={r.from} max={today} onChange={(e) => e.target.value && go({ to: e.target.value })} /></label>
          {isSuper && <label>Branch<select value={branchId || 'all'} onChange={(e) => go({ branch: e.target.value })}><option value="all">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Category<select value={categoryId} onChange={(e) => go({ category: e.target.value })}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive ? '' : ' (off)'}</option>)}</select></label>
          <form onSubmit={(e) => { e.preventDefault(); go({ q: search.trim() }) }}><label>Search<input value={search} placeholder="Remark, paid to…" onChange={(e) => setSearch(e.target.value)} onBlur={() => search.trim() !== q && go({ q: search.trim() })} /></label></form>
        </div>
      </div>

      <div className="table-summary">
        {/* a branch, category or search on: the small "of" number is the whole period without it */}
        <Stat value={r.total} of={r.unfiltered?.total} format={inr} tone="text-red" label={`Expenses · ${r.count}${r.unfiltered ? ` of ${r.unfiltered.count}` : ''} entr${r.count === 1 ? 'y' : 'ies'}${filtered ? ' (filtered)' : ''}`} />
        {can.collection && <>
          <Stat value={r.collected} of={r.unfiltered?.collected} format={inr} tone="text-green" label="Fees collected" />
          <Stat value={r.net} of={r.unfiltered?.net} format={inr} tone={r.net < 0 ? 'text-red' : 'text-green'} label={`Net profit${filtered ? ' (against the filtered expenses)' : ''}${r.collected ? ` · ${Math.round((r.net * 100) / r.collected)}% margin` : ''}`} />
        </>}
      </div>

      {!single && (
        <div className="panel">
          <div className="panel-header"><div><h2>{can.collection ? 'Collected against expenses' : 'Expenses'} per {r.by}</h2><span>{r.by === 'day' ? 'Each pair of bars is one day.' : 'Each pair of bars is one month.'} Point at a bar for the net profit.</span></div>{can.collection && <ProfitLegend />}</div>
          <ProfitBars series={r.series.map((s) => ({ key: s.key, collected: can.collection ? s.collected : 0, spent: s.spent }))} />
        </div>
      )}

      {(budgets.length > 0 || can.budget) && (
        <div className="panel">
          <div className="panel-header"><div><h2>Monthly budgets — {monthName}</h2><span>{budgets.length ? 'Spent this month against each category’s budget. Amber from 80%, red once passed.' : 'No budgets yet. Set a monthly amount per category to be warned before it is all spent.'}</span></div>
            {can.budget && <button type="button" className="filter-button" onClick={() => setSetting(true)}><Target size={14} /> Set budgets</button>}</div>
          {budgets.length > 0 && <ul className="col-rank budget-list">
            {budgets.map((b) => (
              <li key={`${b.branchId}-${b.categoryId}`}>
                <div><span>{b.category}{isSuper && !branchId ? <small> · {b.branch}</small> : null}</span><strong className={b.state === 'over' ? 'text-red' : b.state === 'near' ? 'text-amber' : ''}>{inr(b.spent)} <small>of {inr(b.budget)}</small></strong></div>
                <div className="track"><i style={{ width: `${Math.min(100, Math.max(1.5, b.pct))}%`, background: b.state === 'over' ? '#ef4444' : b.state === 'near' ? '#f59e0b' : '#10b981' }} /></div>
                <small>{b.pct}% used · {b.state === 'over' ? `over by ${inr(b.spent - b.budget)}` : `${inr(b.budget - b.spent)} left`}</small>
              </li>
            ))}
          </ul>}
        </div>
      )}

      <div className={multiBranch ? 'col-grid' : ''}>
        <div className="panel"><div className="panel-header"><div><h2>By category</h2><span>Where the money went.</span></div></div><Rank items={r.byCategory} total={r.total} /></div>
        {multiBranch ? (
          <div className="panel"><div className="panel-header"><div><h2>By branch</h2><span>{can.collection ? 'Each branch’s expenses, collection and net profit.' : 'Each branch’s expenses.'}</span></div></div>
            <div className="table-scroll"><table style={{ minWidth: 0 }}>
              <thead><tr><th>Branch</th><th style={{ textAlign: 'right' }}>Expenses</th>{can.collection && <><th style={{ textAlign: 'right' }}>Collected</th><th style={{ textAlign: 'right' }}>Net profit</th></>}</tr></thead>
              <tbody>
                {r.byBranch.map((b) => <tr key={b.name}><td><strong>{b.name}</strong><small>{b.count} entr{b.count === 1 ? 'y' : 'ies'}</small></td><td style={{ textAlign: 'right' }}>{inr(b.total)}</td>
                  {can.collection && <><td style={{ textAlign: 'right' }}>{b.name === 'Head office' ? '—' : inr(b.collected)}</td><td style={{ textAlign: 'right' }} className={b.collected - b.total < 0 ? 'text-red' : 'text-green'}>{inr(b.collected - b.total)}</td></>}</tr>)}
                {!r.byBranch.length && <tr><td colSpan={4} style={{ textAlign: 'center', padding: 20, color: '#8b98aa' }}>No expenses in this period.</td></tr>}
              </tbody>
            </table></div>
          </div>
        ) : null}
      </div>

      <div className="panel table-panel">
        <div className="panel-header"><div><h2>Expenses</h2><span>{`${r.count} entr${r.count === 1 ? 'y' : 'ies'}, newest first.`}</span></div></div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Date</th><th>Category</th>{isSuper && <th>Branch</th>}<th>Remark</th><th>Paid to</th><th>Proof</th><th>Added by</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {r.rows.map((x) => (
                <tr key={x.id}>
                  <td>{fmtLong(x.spentOn)}</td>
                  <td><strong>{x.category}</strong></td>
                  {isSuper && <td>{x.branch ?? 'Head office'}</td>}
                  <td className="cal-remark" style={{ maxWidth: 320 }}>{x.remark}</td>
                  <td>{x.paidTo ?? '—'}{x.mode && <small>{x.mode}</small>}</td>
                  <td><Files files={x.files} /></td>
                  <td>{x.createdBy ?? '—'}</td>
                  <td style={{ textAlign: 'right' }}><strong>{inr(x.amount)}</strong></td>
                  <td>
                    <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                      {(can.update || mayFiles(x)) && <button type="button" className="filter-button icon-only" title={can.update ? 'Edit, and add or remove proof' : 'Add or remove proof'} aria-label="Edit expense" onClick={() => setEditing({ row: x })}><Pencil size={14} /></button>}
                      {can.delete && <DeleteButton what={`Expense of ${inr(x.amount)} (${x.category})`} run={() => deleteExpenseAction(x.id)} onDone={() => router.refresh()} />}
                    </div>
                  </td>
                </tr>
              ))}
              {!r.rows.length && <tr><td colSpan={isSuper ? 9 : 8} style={{ textAlign: 'center', padding: 28, color: '#8b98aa' }}>No expenses in this period.{can.create ? ' Use “Add expense” to enter one.' : ''}</td></tr>}
            </tbody>
            {r.rows.length > 0 && <tfoot><tr><td colSpan={isSuper ? 7 : 6} style={{ textAlign: 'right', fontWeight: 700 }}>{r.count > r.rows.length ? 'Total of the period (every page)' : 'Total expenses'}</td><td style={{ textAlign: 'right', fontWeight: 800 }}>{inr(r.total)}</td><td /></tr></tfoot>}
          </table>
        </div>
        <Pager page={r.page} pages={Math.max(1, Math.ceil(r.count / r.size))} total={r.count} shown={r.rows.length} loading={false} noun="expenses"
          setPage={(p) => go({ page: p ? String(p + 1) : '' })} size={r.size} setSize={(n) => { storeSize(n); go({ size: String(n) }) }} />
      </div>

      {editing && <ExpenseForm row={editing.row} categories={categories} paymentModes={paymentModes} branches={branches} isSuper={isSuper} today={today}
        defaultBranch={branchId || actingBranchId || ''} editFields={!editing.row || can.update} onClose={() => setEditing(null)}
        onDone={(m) => { setEditing(null); notify(m); router.refresh() }} />}
      {setting && <BudgetsForm categories={categories} budgets={allBudgets} branches={branches} isSuper={isSuper} branchId={branchId || actingBranchId || ''}
        onClose={() => setSetting(false)} onDone={(m) => { setSetting(false); notify(m); router.refresh() }} />}
      {cats && <CategoriesForm categories={categories} onClose={() => setCats(false)} onChanged={() => router.refresh()} />}
    </section>
  )
}

function Files({ files }: { files: ExpenseRow['files'] }) {
  if (!files.length) return <span className="text-amber" style={{ fontSize: 12.5 }}>None</span>
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      {files.map((f) => (
        <a key={f.id} href={`/expense-files/${f.id}`} target="_blank" rel="noreferrer" title={`${f.fileName} · ${kb(f.sizeBytes)}`} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 12.5, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {f.mime === 'application/pdf' ? <FileText size={13} /> : <ImageIcon size={13} />}{f.fileName}
        </a>
      ))}
    </div>
  )
}

function Rank({ items, total }: { items: { name: string; total: number; count: number }[]; total: number }) {
  const max = Math.max(...items.map((i) => i.total), 1)
  if (!items.length) return <p className="section-hint" style={{ margin: 0 }}>No expenses in this period.</p>
  return (
    <ul className="col-rank">
      {items.map((i) => (
        <li key={i.name}>
          <div><span>{i.name}</span><strong>{inr(i.total)}</strong></div>
          <div className="track"><i style={{ width: `${Math.max(1.5, (i.total / max) * 100)}%`, background: '#ef4444' }} /></div>
          <small>{i.count} entr{i.count === 1 ? 'y' : 'ies'} · {total ? Math.round((i.total * 1000) / total) / 10 : 0}% of the expenses</small>
        </li>
      ))}
    </ul>
  )
}

/** Uploads the picked files one by one; returns the errors (file name: why). */
async function uploadAll(expenseId: string, files: File[]) {
  const errors: string[] = []
  for (const file of files) {
    const fd = new FormData(); fd.set('expenseId', expenseId); fd.set('file', file)
    const res = await fetch('/api/expense-files', { method: 'POST', body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Upload failed' }))
    if (!res.ok) errors.push(`${file.name}: ${res.error}`)
  }
  return errors
}

function ExpenseForm({ row, categories, paymentModes, branches, isSuper, today, defaultBranch, editFields, onClose, onDone }: {
  row: ExpenseRow | null; categories: ExpenseCategory[]; paymentModes: { id: string; value: string }[]; branches: Opt[]; isSuper: boolean; today: string
  defaultBranch: string; editFields: boolean; onClose: () => void; onDone: (m: string) => void
}) {
  const [f, setF] = useState({
    branchId: row ? row.branchId ?? '' : defaultBranch, categoryId: row?.categoryId ?? '', amount: row ? String(row.amount / 100) : '', spentOn: row?.spentOn ?? today,
    paidTo: row?.paidTo ?? '', modeId: row?.modeId ?? '', remark: row?.remark ?? '', otherLabel: row?.otherLabel ?? '',
  })
  const other = /^others?$/i.test(categories.find((c) => c.id === f.categoryId)?.name.trim() ?? '')
  const [kept, setKept] = useState(row?.files ?? [])
  const [picked, setPicked] = useState<File[]>([])
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  const offered = categories.filter((c) => c.isActive || c.id === row?.categoryId)
  const pick = (list: FileList | null) => {
    const add = [...(list ?? [])]
    const big = add.find((x) => x.size > MAX_MB * 1024 * 1024)
    if (big) setErr(`${big.name} is larger than ${MAX_MB} MB`)
    setPicked((p) => [...p, ...add.filter((x) => x.size <= MAX_MB * 1024 * 1024)].slice(0, 10))
    if (input.current) input.current.value = ''
  }
  const removeKept = (id: string) => start(async () => {
    const res = await deleteExpenseFileAction(id)
    if (!res.ok) return setErr(res.error)
    setKept((k) => k.filter((x) => x.id !== id))
  })
  const submit = () => start(async () => {
    setErr('')
    const data = { ...f, branchId: isSuper ? f.branchId || null : undefined, modeId: f.modeId || null, paidTo: f.paidTo || null, otherLabel: other ? f.otherLabel : null }
    let id = row?.id
    let budget: BudgetRow | null = null
    if (!row) {
      const res = await createExpenseAction(data)
      if (!res.ok) return setErr(res.error)
      id = res.data!.id; budget = res.data!.budget
    } else if (editFields) {
      const res = await updateExpenseAction(row.id, data)
      if (!res.ok) return setErr(res.error)
      budget = res.data?.budget ?? null
    }
    const errors = picked.length ? await uploadAll(id!, picked) : []
    if (errors.length) { setPicked([]); return setErr(`Saved, but some proof was not uploaded — ${errors.join('; ')}. Open the expense again to retry.`) }
    const warn = budget ? ` — ${budget.category} is ${budget.state === 'over' ? `over its budget by ${inr(budget.spent - budget.budget)}` : `at ${budget.pct}% of its budget`} this month` : ''
    onDone(`${row ? 'Expense saved' : 'Expense added'}${warn}`)
  })
  const dis = !editFields
  return (
    <Modal title={row ? 'Edit expense' : 'Add expense'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="wl-form">
          {isSuper && <label className="wide">Branch<select value={f.branchId} disabled={dis} onChange={(e) => setF({ ...f, branchId: e.target.value })}><option value="">Head office (its own expense)</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Category<span className="required-mark">*</span><select required value={f.categoryId} disabled={dis} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">Choose…</option>{offered.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Amount (₹)<span className="required-mark">*</span><input required type="number" min="0.01" step="0.01" inputMode="decimal" value={f.amount} disabled={dis} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          {other && <label className="wide">What was it?<span className="required-mark">*</span><input required autoFocus minLength={2} maxLength={80} value={f.otherLabel} placeholder="e.g. Diwali decoration, courier, plumber" disabled={dis} onChange={(e) => setF({ ...f, otherLabel: e.target.value })} />
            <small className="reg-note">Shown as “{categories.find((c) => c.id === f.categoryId)?.name}: {f.otherLabel || '…'}” in the list, the totals and the download.</small></label>}
          <label>Date<span className="required-mark">*</span><DateInput type="date" required value={f.spentOn} max={today} disabled={dis} onChange={(e) => setF({ ...f, spentOn: e.target.value })} /></label>
          <label>Mode of payment<select value={f.modeId} disabled={dis} onChange={(e) => setF({ ...f, modeId: e.target.value })}><option value="">Not recorded</option>{paymentModes.map((m) => <option key={m.id} value={m.id}>{m.value}</option>)}</select></label>
          <label className="wide">Paid to<input value={f.paidTo} maxLength={120} placeholder="Landlord, vendor, staff member…" disabled={dis} onChange={(e) => setF({ ...f, paidTo: e.target.value })} /></label>
          <label className="wide">Remark<span className="required-mark">*</span><textarea required rows={3} maxLength={1000} value={f.remark} placeholder="What the money was for, e.g. October rent, electricity bill for September" disabled={dis} onChange={(e) => setF({ ...f, remark: e.target.value })} /></label>
          <div className="wide">
            <label style={{ fontSize: 12.5, fontWeight: 600 }}>Proof (bill, receipt, invoice)</label>
            <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
              {kept.map((x) => (
                <div key={x.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                  <Paperclip size={14} /><a href={`/expense-files/${x.id}`} target="_blank" rel="noreferrer">{x.fileName}</a><small style={{ color: '#8b98aa' }}>{kb(x.sizeBytes)}</small>
                  <button type="button" className="filter-button icon-only" title="Remove this file" aria-label={`Remove ${x.fileName}`} disabled={pending} onClick={() => removeKept(x.id)}><Trash2 size={13} /></button>
                </div>
              ))}
              {picked.map((x, i) => (
                <div key={`${x.name}-${i}`} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                  <Paperclip size={14} /><span>{x.name}</span><small style={{ color: '#8b98aa' }}>{kb(x.size)} · to upload</small>
                  <button type="button" className="filter-button icon-only" aria-label={`Do not upload ${x.name}`} onClick={() => setPicked((p) => p.filter((_, j) => j !== i))}><X size={13} /></button>
                </div>
              ))}
              <input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => pick(e.target.files)} />
              <small className="reg-note">PDF, JPG, PNG or WebP, up to {MAX_MB} MB each, at most 10 per expense.</small>
            </div>
          </div>
        </div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : row ? 'Save' : 'Add expense'}</button></div>
      </form>
    </Modal>
  )
}

/** Head office: the list of categories every branch picks from. A category in use is switched off, never removed. */
function CategoriesForm({ categories, onClose, onChanged }: { categories: ExpenseCategory[]; onClose: () => void; onChanged: () => void }) {
  const [list, setList] = useState(categories)
  const [name, setName] = useState('')
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null)
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const save = (id: string | null, n: string, sortOrder?: number) => start(async () => {
    setErr('')
    const res = await saveExpenseCategoryAction({ id, name: n, sortOrder })
    if (!res.ok) return setErr(res.error)
    if (id) setList((l) => l.map((c) => (c.id === id ? { ...c, name: n.trim() } : c)))
    else setList((l) => [...l, { id: res.data!.id, name: n.trim(), sortOrder: sortOrder ?? 50, isActive: true, used: 0 }])
    setName(''); setEdit(null); onChanged()
  })
  const toggle = (c: ExpenseCategory) => start(async () => {
    const res = await setExpenseCategoryActiveAction(c.id, !c.isActive)
    if (!res.ok) return setErr(res.error)
    setList((l) => l.map((x) => (x.id === c.id ? { ...x, isActive: !c.isActive } : x))); onChanged()
  })
  return (
    <Modal title="Expense categories" onClose={onClose}>
      <p className="section-hint">One list for every branch. A category switched off stays on the expenses already in it but is no longer offered.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(null, name, 50) }} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <input value={name} placeholder="New category, e.g. Housekeeping" maxLength={60} onChange={(e) => setName(e.target.value)} style={{ flex: 1, padding: '9px 11px', border: '1px solid #dcdff0', borderRadius: 10 }} />
        <button className="button primary" disabled={pending || name.trim().length < 2}><Plus size={15} /> Add</button>
      </form>
      <div className="table-scroll" style={{ maxHeight: 380 }}><table style={{ minWidth: 0 }}>
        <thead><tr><th>Category</th><th>Expenses</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id}>
              <td>{edit?.id === c.id
                ? <form onSubmit={(e) => { e.preventDefault(); save(c.id, edit.name, c.sortOrder) }} style={{ display: 'flex', gap: 6 }}><input autoFocus value={edit.name} maxLength={60} onChange={(e) => setEdit({ ...edit, name: e.target.value })} style={{ padding: '6px 9px', border: '1px solid #dcdff0', borderRadius: 8 }} /><button className="button primary small" disabled={pending}>Save</button></form>
                : <><strong>{c.name}</strong>{!c.isActive && <small>Switched off</small>}</>}</td>
              <td>{c.used}</td>
              <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="filter-button icon-only" aria-label={`Rename ${c.name}`} title="Rename" onClick={() => setEdit({ id: c.id, name: c.name })}><Pencil size={14} /></button>
                <button type="button" className="filter-button" disabled={pending} onClick={() => toggle(c)}>{c.isActive ? 'Switch off' : 'Switch on'}</button>
              </div></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <Err msg={err} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}

/** The monthly budget of each category, for one branch (head office: any branch, or its own). Empty = no budget. */
function BudgetsForm({ categories, budgets, branches, isSuper, branchId: initialBranch, onClose, onDone }: {
  categories: ExpenseCategory[]; budgets: BudgetRow[]; branches: Opt[]; isSuper: boolean; branchId: string; onClose: () => void; onDone: (m: string) => void
}) {
  const [branchId, setBranchId] = useState(initialBranch)
  const current = (b: string) => Object.fromEntries(budgets.filter((x) => (x.branchId ?? '') === b).map((x) => [x.categoryId, String(x.budget / 100)]))
  const [amounts, setAmounts] = useState<Record<string, string>>(() => current(initialBranch))
  const [touched, setTouched] = useState<Set<string>>(new Set()) // only what was changed is saved
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const list = categories.filter((c) => c.isActive || amounts[c.id])
  const total = list.reduce((n, c) => n + (Number(amounts[c.id]) || 0), 0)
  return (
    <Modal title="Monthly budgets" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); start(async () => {
        const res = await saveBudgetsAction({ branchId: isSuper ? branchId || null : null, amounts: Object.fromEntries([...touched].map((id) => [id, Number(amounts[id]) || 0])) })
        if (!res.ok) return setErr(res.error)
        onDone('Budgets saved')
      }) }}>
        <p className="section-hint" style={{ marginTop: 0 }}>The amount each category may spend every month. Everyone who sees expenses is warned at 80% and once it is passed. Leave empty for no budget.</p>
        {isSuper && <div className="wl-form" style={{ marginBottom: 12 }}><label className="wide">Branch<select value={branchId} onChange={(e) => { setBranchId(e.target.value); setAmounts(current(e.target.value)); setTouched(new Set()) }}><option value="">Head office (its own expenses)</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>}
        <div className="table-scroll" style={{ maxHeight: 380 }}><table style={{ minWidth: 0 }}>
          <thead><tr><th>Category</th><th style={{ textAlign: 'right' }}>Budget a month (₹)</th></tr></thead>
          <tbody>{list.map((c) => (
            <tr key={c.id}><td><strong>{c.name}</strong></td>
              <td style={{ textAlign: 'right' }}><input type="number" min="0" step="1" inputMode="numeric" aria-label={`Budget for ${c.name}`} value={amounts[c.id] ?? ''} placeholder="No budget" onChange={(e) => { setAmounts({ ...amounts, [c.id]: e.target.value }); setTouched(new Set(touched).add(c.id)) }} style={{ width: 150, padding: '7px 10px', border: '1px solid #dcdff0', borderRadius: 8, textAlign: 'right' }} /></td></tr>
          ))}</tbody>
          <tfoot><tr><td style={{ fontWeight: 700 }}>Total a month</td><td style={{ textAlign: 'right', fontWeight: 800 }}>{inr(Math.round(total * 100))}</td></tr></tfoot>
        </table></div>
        <Err msg={err} />
        <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending || !touched.size}>{pending ? 'Saving…' : 'Save budgets'}</button></div>
      </form>
    </Modal>
  )
}
