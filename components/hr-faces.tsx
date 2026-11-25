'use client'
// Face enrolment (HR, on an approved branch tablet): pick the employee, they tick consent, look straight, a little to
// their left and a little to their right; the three looks' face numbers are saved (never a picture). Enrol again
// replaces them; Remove deletes them (the employee then uses a card until enrolled again).
import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ScanFace, Trash2, UserCheck } from 'lucide-react'
import { enrolFaceAction, removeFaceAction } from '@/app/hr-face-actions'
import { Err, Modal } from '@/components/modal'
import { useNavRouter } from '@/components/nav-progress'
import { useNotify } from '@/components/panel-shell'
import { TabletGate } from '@/components/hr-tablet'
import { FaceGuide, toneOf } from '@/components/face-guide'
import { loadFaceId, look, sleep, steadyNumbers, type Look } from '@/lib/face-id'
import type { FacePerson } from '@/modules/hr/face'

export function HrFacesPanel({ people }: { people: FacePerson[] }) {
  return <TabletGate>{(secret) => <Faces people={people} secret={secret} />}</TabletGate>
}

function Faces({ people, secret }: { people: FacePerson[]; secret: string }) {
  const router = useNavRouter()
  const notify = useNotify()
  const [q, setQ] = useState('')
  const [enrolling, setEnrolling] = useState<FacePerson | null>(null)
  const shown = useMemo(() => people.filter((p) => !q || `${p.name} ${p.empCode} ${p.designation ?? ''}`.toLowerCase().includes(q.toLowerCase())), [people, q])
  const done = people.filter((p) => p.enrolledAt).length
  const remove = async (p: FacePerson) => {
    const r = await removeFaceAction(p.userId)
    if (!r.ok) return notify(r.error)
    notify(`${p.name}’s face removed`); router.refresh()
  }
  return (
    <section className="page-container table-page col-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">HR / Face enrolment</p>
          <h1>Face enrolment</h1>
          <p className="subheading">On this approved tablet: enrol each employee’s face (3 looks) with their consent. Only face numbers are saved, never a picture. Enrolled employees check in on the kiosk with their code and a face scan. {done} of {people.length} enrolled.</p>
        </div>
        <div className="row-actions"><input placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="panel table-panel"><div className="table-scroll"><table>
        <thead><tr><th>Employee</th><th>Face</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
        <tbody>{shown.map((p) => (
          <tr key={p.userId}>
            <td><strong>{p.name}</strong><small>{p.empCode}{p.designation ? ` · ${p.designation}` : ''}</small></td>
            <td>{p.enrolledAt ? <span className="text-green"><CheckCircle2 size={14} /> Enrolled<small>{new Date(p.enrolledAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</small></span> : <span className="text-amber">Not enrolled</span>}</td>
            <td><div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className={p.enrolledAt ? 'filter-button' : 'button primary'} onClick={() => setEnrolling(p)}><ScanFace size={14} /> {p.enrolledAt ? 'Enrol again' : 'Enrol face'}</button>
              {p.enrolledAt && <button type="button" className="filter-button icon-only" aria-label={`Remove ${p.name}’s face`} onClick={() => remove(p)}><Trash2 size={14} /></button>}
            </div></td>
          </tr>
        ))}</tbody>
      </table></div></div>
      {enrolling && <EnrolForm person={enrolling} secret={secret} onClose={() => setEnrolling(null)} onDone={() => { notify(`${enrolling.name}’s face enrolled`); setEnrolling(null); router.refresh() }} />}
    </section>
  )
}

const LOOKS = [
  { key: 'front', text: 'Look straight at the camera', ok: (y: number) => Math.abs(y) < 0.1 },
  { key: 'left', text: 'Turn a little to your LEFT', ok: (y: number) => y < -0.1 && y > -0.5 },
  { key: 'right', text: 'Turn a little to your RIGHT', ok: (y: number) => y > 0.1 && y < 0.5 },
]

/**
 * The three looks and Save. askCode (the tablet's own login, nobody from HR there): the employee first types their own
 * employee ID, which must be the chosen employee's.
 */
export function EnrolForm({ person, secret, onClose, onDone, askCode }: { person: Pick<FacePerson, 'userId' | 'name'>; secret: string; onClose: () => void; onDone: () => void; askCode?: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [code, setCode] = useState('')
  const [consent, setConsent] = useState(false)
  const [ready, setReady] = useState<'loading' | 'on' | 'off'>('loading')
  const [got, setGot] = useState<number[][]>([])
  const [hint, setHint] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [guide, setGuide] = useState<Look | null>(null)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    let stream: MediaStream | null = null
    Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 } }, audio: false }), loadFaceId()])
      .then(([s]) => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play() } setReady('on') })
      .catch(() => setReady('off'))
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])
  const next = LOOKS[got.length]
  // one look at a time (never piling up): the guide, and each look taken by itself when the face is green and the head
  // is held the right way for a moment; its face numbers are the average of a few frames
  useEffect(() => {
    if (ready !== 'on') return
    let on = true, steady = 0
    void (async () => {
      const f = await loadFaceId()
      while (on) {
        const v = video.current
        if (!v?.videoWidth) { await sleep(150); continue }
        const l = await look(f, v)
        if (!on) return
        setGuide(l)
        if (!consent || !next || busy) { steady = 0; setHint(''); await sleep(200); continue }
        if (!l.ok) { steady = 0; setHint(l.reason ?? ''); await sleep(80); continue }
        if (!next.ok(l.yaw)) { steady = 0; setHint(next.text); await sleep(80); continue }
        setHint('Hold still…')
        if (++steady < 3) { await sleep(80); continue }
        const n = await steadyNumbers(f, v)
        if (!on) return
        steady = 0
        if (n) { setGot((g) => [...g, n]); setHint(''); setFlash(true); setTimeout(() => setFlash(false), 500); return } // the next look starts its own loop
        await sleep(80)
      }
    })()
    return () => { on = false }
  }, [ready, consent, next, busy])
  const save = async () => {
    setBusy(true); setErr('')
    const r = await enrolFaceAction(secret, { userId: person.userId, descriptors: got, consent, confirmCode: askCode ? code.trim() : null })
    setBusy(false)
    if (!r.ok) { setErr(r.error); setGot([]); return }
    onDone()
  }
  return (
    <Modal title={`Enrol face · ${person.name}`} onClose={onClose} wide>
      <div style={{ display: 'grid', gap: 12 }}>
        {askCode && <label style={{ display: 'grid', gap: 4 }}><span><strong>{person.name}</strong>, type your own employee ID</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="e.g. EMP001" style={{ fontSize: 18 }} /></label>}
        <label className="checkbox-row" style={{ whiteSpace: 'normal', alignItems: 'flex-start' }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span><strong>{person.name} agrees</strong> that their face numbers (not a picture) are kept by techcadd to mark their attendance on the branch tablet, and that they can ask HR to delete them at any time.</span></label>
        <div style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', background: '#000', aspectRatio: '4 / 3', maxHeight: 420,
          border: `4px solid ${flash || (toneOf(guide) === 'good' && (!next || next.ok(guide?.yaw ?? 9))) ? '#22c55e' : toneOf(guide) === 'warn' ? '#f59e0b' : '#ffffff33'}` }}>
          <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
          {ready === 'on' && <FaceGuide look={guide} video={video} label={toneOf(guide) === 'warn' ? guide?.reason : next && consent && guide?.ok && !next.ok(guide.yaw) ? next.text : undefined} />}
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: '#000a', color: '#fff', padding: '8px 12px', fontSize: 15 }}>
            {ready === 'off' ? 'Camera or face scan not available on this device.' : ready === 'loading' ? 'Starting…' : !consent ? 'Tick the consent box to start.' : next ? `${got.length + 1} of 3 · ${next.text}${hint && hint !== next.text ? ` · ${hint}` : ''}` : 'All 3 looks taken.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>{LOOKS.map((l, i) => <span key={l.key} className={i < got.length ? 'text-green' : 'section-hint'} style={{ fontWeight: i < got.length ? 700 : 400 }}>{i < got.length ? <CheckCircle2 size={14} /> : <UserCheck size={14} />} {l.key}</span>)}
          {got.length === 3 && <strong className="text-green">All 3 taken: press Save face</strong>}</div>
        <Err msg={err} />
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          {got.length > 0 && <button type="button" className="filter-button" disabled={busy} onClick={() => setGot([])}>Start again</button>}
          <button type="button" className="button primary" disabled={busy || got.length < 3 || !consent || (askCode && !code.trim())} onClick={save}>{busy ? 'Saving…' : 'Save face'}</button>
        </div>
      </div>
    </Modal>
  )
}
