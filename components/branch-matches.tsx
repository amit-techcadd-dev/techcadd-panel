'use client'
// "Already known": while a mobile number (or e-mail / date of birth) is typed, the same person in this or other
// branches, with what each branch has on them (an admission, a lead, a call). Another branch's person is shown masked;
// "Use these details" fetches their full record (logged) and copies it into the form, so it is not typed in again.
import { useEffect, useState } from 'react'
import { Building2, UserCheck } from 'lucide-react'
import { branchMatchDetailsAction, branchMatchesAction } from '@/app/actions'
import type { BranchMatch } from '@/modules/people/matches'

const fmt = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const KIND = { admission: 'Admission', lead: 'Lead / enquiry', call: 'Random call' } as const
const ON = { mobile: 'mobile', email: 'e-mail', dob: 'date of birth + name' } as const

export function BranchMatches({ phone, email, dob, firstName, excludePersonId, onUse, title }: {
  phone?: string | null; email?: string | null; dob?: string | null; firstName?: string | null; excludePersonId?: string | null
  /** given on a form: a button to copy the person's details in */
  onUse?: (m: BranchMatch) => void
  title?: string
}) {
  const [found, setFound] = useState<BranchMatch[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const use = async (m: BranchMatch) => {
    if (!onUse) return
    if (m.full) return onUse(m)
    setBusy(m.personId); setErr('')
    const r = await branchMatchDetailsAction({ phone, email, dob: dob || null, firstName, excludePersonId }, m.personId)
    setBusy(null)
    if (!r.ok || !r.data) return setErr(r.ok ? 'Could not open the details' : r.error)
    onUse(r.data)
  }
  const key = JSON.stringify([phone?.replace(/\D/g, '').slice(-10) ?? '', email?.trim().toLowerCase() ?? '', dob ?? '', firstName?.trim().toLowerCase() ?? ''])
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      branchMatchesAction({ phone, email, dob: dob || null, firstName, excludePersonId }).then((r) => live && setFound(r.ok ? r.data ?? [] : []))
    }, 400)
    return () => { live = false; clearTimeout(t) }
  }, [key, excludePersonId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!found.length) return null
  const other = found.filter((m) => !m.sameBranch)
  return (
    <div className="fee-note" role="status" style={{ margin: '12px 0', display: 'grid', gap: 10, gridColumn: '1 / -1' }}>
      <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Building2 size={15} />
        {title ?? (other.length ? `Already on record in ${[...new Set(other.map((m) => m.branch))].join(', ')}${found.length > other.length ? ' and in this branch' : ''}` : 'Already on record in this branch')}
      </strong>
      {found.map((m) => (
        <div key={m.personId} style={{ display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div><b>{m.firstName} {m.lastName ?? ''}</b> · {m.phone}{m.email ? ` · ${m.email}` : ''} · <span style={{ color: 'var(--muted)' }}>{m.sameBranch ? 'this branch' : m.branch}, matched on {m.matchedOn.map((x) => ON[x]).join(', ')}</span></div>
            {m.records.length
              ? <ul style={{ margin: '4px 0 0 18px' }}>{m.records.map((r, i) => <li key={i}>{KIND[r.kind]}{r.no ? ` ${r.no}` : ''} · {r.status.replace('_', ' ')}{r.course ? ` · ${r.course}` : ''} · {fmt(r.at)}</li>)}</ul>
              : <small>No call, lead or admission yet.</small>}
            {!m.sameBranch && m.records.some((r) => r.kind === 'admission' && (r.status === 'active' || r.status === 'on_hold'))
              ? <small className="text-red" style={{ display: 'block' }}>Still on a course at {m.branch}: they can be registered here once it is completed there (or {m.branch} moves them with Request Transfer).</small>
              : !m.sameBranch && m.records.some((r) => r.kind === 'admission') && <small style={{ display: 'block' }}>Their course at {m.branch} is over: register them here for the new course with &ldquo;Use these details&rdquo;.</small>}
          </div>
          {onUse && <button type="button" className="filter-button" disabled={busy === m.personId} title={m.full ? undefined : 'Their full details are copied in (and the look-up is logged)'} onClick={() => void use(m)}><UserCheck size={14} /> {busy === m.personId ? 'Opening…' : 'Use these details'}</button>}
        </div>
      ))}
      {err && <small className="text-red">{err}</small>}
    </div>
  )
}

/** For forms whose fields are not held in state: fills the named inputs that are still empty. */
export function fillForm(form: HTMLFormElement | null, values: Record<string, string | null | undefined>) {
  if (!form) return
  for (const [name, v] of Object.entries(values)) {
    const el = form.elements.namedItem(name) as HTMLInputElement | null
    if (v && el && 'value' in el && !el.value) el.value = v
  }
}

const last10 = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '').slice(-10)

/**
 * Under an e-mail box: the students already using this e-mail, other than the one being entered (a different mobile
 * no.). The same branch cannot give one e-mail to two students (it is the portal login): `onClash` gets the reason
 * then, '' once it is solved by using that student (`onUse`) or another e-mail (`onNewEmail`).
 */
export function EmailInUse({ email, phone, onUse, onNewEmail, onClash }: {
  email: string; phone: string
  /** absent when the student is already fixed (an enquiry or an upgrade): only another e-mail is offered */
  onUse?: (m: BranchMatch) => void
  onNewEmail: () => void
  onClash: (why: string) => void
}) {
  const [found, setFound] = useState<BranchMatch[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const key = email.trim().toLowerCase()
  useEffect(() => {
    let live = true
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key)) { setFound([]); return }
    const t = setTimeout(() => {
      branchMatchesAction({ email: key }).then((r) => live && setFound(r.ok ? (r.data ?? []).filter((m) => m.matchedOn.includes('email')) : []))
    }, 400)
    return () => { live = false; clearTimeout(t) }
  }, [key])
  const others = found.filter((m) => !(m.full && last10(m.phone) && last10(m.phone) === last10(phone)))
  const here = others.filter((m) => m.sameBranch)
  const why = here.length ? `This e-mail is already used by ${here[0].firstName} ${here[0].lastName ?? ''}`.trim() + '. Use that student, or enter a different e-mail.' : ''
  useEffect(() => { onClash(why) }, [why]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!others.length) return null
  const use = async (m: BranchMatch) => {
    if (!onUse) return
    if (m.full) return onUse(m)
    setBusy(m.personId); setErr('')
    const r = await branchMatchDetailsAction({ email: key }, m.personId)
    setBusy(null)
    if (!r.ok || !r.data) return setErr(r.ok ? 'Could not open the details' : r.error)
    onUse(r.data)
  }
  return (
    <div className="fee-note" role="alert" style={{ margin: '4px 0 0', display: 'grid', gap: 10, gridColumn: '1 / -1' }}>
      <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Building2 size={15} />
        {here.length ? 'This e-mail is already used by another student' : 'This e-mail is already on record in another branch'}</strong>
      {others.map((m) => {
        const reg = m.records.find((r) => r.kind === 'admission')
        return (
          <div key={m.personId} style={{ display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}><b>{m.firstName} {m.lastName ?? ''}</b> · {m.phone} · <span style={{ color: 'var(--muted)' }}>{m.sameBranch ? 'this branch' : m.branch}</span>
              <div><small>{reg ? `Already registered: ${reg.no ?? ''}${reg.course ? ` · ${reg.course}` : ''} · ${reg.status.replace('_', ' ')}` : 'Not registered yet (a call or lead).'}</small></div></div>
            {onUse && <button type="button" className="filter-button" disabled={busy === m.personId} onClick={() => void use(m)}><UserCheck size={14} /> {busy === m.personId ? 'Opening…' : 'Use this student'}</button>}
          </div>
        )
      })}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="filter-button" onClick={onNewEmail}>Enter a different e-mail</button>
        <small>{here.length ? (onUse ? 'One e-mail is one student: it is their portal login.' : 'This student is already chosen, so enter their own e-mail.') : 'If it is the same student, use their details; otherwise enter their own e-mail.'}</small>
      </div>
      {err && <small className="text-red">{err}</small>}
    </div>
  )
}
