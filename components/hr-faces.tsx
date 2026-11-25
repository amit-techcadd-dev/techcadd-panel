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
  { key: 'front', text: 'Look straight at the camera', ok: (y: number) => Math.abs(y) < 0.14 },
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
  // the camera starts taking the looks once the ID is typed (on the tablet) and the consent ticked
  const canStart = consent && (!askCode || !!code.trim())
  // one look at a time (never piling up): the guide, and each look taken by itself when the face is green and the head
  // is held the right way for a moment; its face numbers are the average of a few frames
  useEffect(() => {
    if (ready !== 'on') return
    let on = true, steady = 0
    void (async () => {
      const f = await loadFaceId()
      while (on) {
        try {
          const v = video.current
          if (!v?.videoWidth) { await sleep(150); continue }
          const l = await look(f, v)
          if (!on) return
          setGuide(l)
          if (!canStart || !next || busy) { steady = 0; setHint(''); await sleep(200); continue }
          if (!l.ok) { steady = 0; setHint(l.reason ?? ''); await sleep(80); continue }
          if (!next.ok(l.yaw)) { steady = 0; setHint(next.text); await sleep(80); continue }
          setHint('Hold still…')
          if (++steady < 2) { await sleep(80); continue }
          setHint('Taking the picture…')
          const n = await steadyNumbers(f, v)
          if (!on) return
          steady = 0
          if (n) { setGot((g) => [...g, n]); setHint(''); setFlash(true); setTimeout(() => setFlash(false), 500); return } // the next look starts its own loop
          setHint('Could not read the face: hold still, face the light')
          await sleep(300)
        } catch (e) {
          // never stop silently: say so and keep trying
          if (!on) return
          steady = 0
          setHint(e instanceof Error ? e.message : 'Could not read the face: try again')
          await sleep(600)
        }
      }
    })()
    return () => { on = false }
  }, [ready, canStart, next, busy])
  const save = async () => {
    setBusy(true); setErr('')
    const r = await enrolFaceAction(secret, { userId: person.userId, descriptors: got, consent, confirmCode: askCode ? code.trim() : null })
    setBusy(false)
    if (!r.ok) { setErr(r.error); setGot([]); return }
    onDone()
  }
  const green = flash || (toneOf(guide) === 'good' && !!next && next.ok(guide?.yaw ?? 9))
  const stepTone = (done: boolean, on: boolean) => ({ background: done ? '#dcfce7' : on ? '#eef2ff' : '#f8fafc', borderColor: done ? '#86efac' : on ? '#a5b4fc' : '#e2e8f0' })
  const dot = (n: number, done: boolean) => <b style={{ display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: '50%', flex: 'none', background: done ? '#22c55e' : '#4f46e5', color: '#fff', fontSize: 14 }}>{done ? <CheckCircle2 size={16} /> : n}</b>
  const idOk = !askCode || !!code.trim()
  return (
    <Modal title={`Face save · ${person.name}`} onClose={onClose} className="modal-card enrol-modal">
      <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
        {askCode && (
          <label style={{ display: 'grid', gap: 8, padding: 14, border: '2px solid', borderRadius: 14, ...stepTone(idOk, !idOk) }}>
            <span style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 700, fontSize: 16 }}>{dot(1, idOk)} {person.name}, type your own employee ID</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="e.g. EMP001"
              style={{ fontSize: 22, padding: '12px 14px', borderRadius: 12, border: '2px solid #cbd5e1', letterSpacing: 1, width: '100%', minWidth: 0, boxSizing: 'border-box' }} />
          </label>
        )}
        <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: 14, border: '2px solid', borderRadius: 14, cursor: 'pointer', ...stepTone(consent, idOk && !consent) }}>
          {dot(askCode ? 2 : 1, consent)}
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ width: 26, height: 26, flex: 'none', margin: 0, accentColor: '#22c55e', cursor: 'pointer' }} />
          <span style={{ whiteSpace: 'normal', minWidth: 0, fontSize: 15, lineHeight: 1.45 }}><strong>I agree.</strong> Only my face numbers (not a picture) are kept by techcadd to mark my attendance on this branch tablet; I can ask HR to delete them at any time.</span>
        </label>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 700, fontSize: 16 }}>{dot(askCode ? 3 : 2, got.length === 3)} Look at the camera: front, a little left, a little right <span style={{ fontWeight: 400, color: '#64748b', fontSize: 14 }}>(taken by itself when the box is green)</span></div>
        <div style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', background: '#000', aspectRatio: '4 / 3', width: '100%', maxHeight: '52vh', border: `4px solid ${green ? '#22c55e' : toneOf(guide) === 'warn' ? '#f59e0b' : '#cbd5e1'}` }}>
          <video ref={video} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', display: 'block' }} />
          {ready === 'on' && canStart && <FaceGuide look={guide} video={video} label={toneOf(guide) === 'warn' ? guide?.reason : next && guide?.ok && !next.ok(guide.yaw) ? next.text : undefined} />}
          {ready === 'on' && !canStart && <div style={{ position: 'absolute', inset: 0, background: '#0f1437e6', color: '#fff', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 6, textAlign: 'center', padding: 16 }}>
            <ScanFace size={56} /><strong style={{ fontSize: 18 }}>{!idOk ? 'Type your employee ID first' : 'Tick “I agree” to start the camera'}</strong></div>}
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: green ? '#166534e6' : '#000b', color: '#fff', padding: '10px 14px', fontSize: 16, fontWeight: 600 }}>
            {ready === 'off' ? 'Camera or face scan not available on this device.' : ready === 'loading' ? 'Starting the face scan…' : !canStart ? 'Waiting for the steps above' : next ? `${got.length + 1} of 3 · ${hint || next.text}` : 'All 3 looks taken: press Save face'}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {LOOKS.map((l, i) => {
            const done = i < got.length, on = i === got.length && canStart
            return <div key={l.key} style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center', padding: '10px 8px', borderRadius: 12, border: '2px solid', fontWeight: 700, textTransform: 'capitalize', ...stepTone(done, on), color: done ? '#166534' : on ? '#3730a3' : '#64748b' }}>
              {done ? <CheckCircle2 size={18} /> : <UserCheck size={18} />} {l.key}</div>
          })}
        </div>
        <Err msg={err} />
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          {got.length > 0 && <button type="button" className="button secondary" disabled={busy} onClick={() => setGot([])}>Start again</button>}
          <button type="button" className="button primary" style={{ fontSize: 17, padding: '12px 22px' }} disabled={busy || got.length < 3 || !consent || !idOk} onClick={save}>{busy ? 'Saving…' : 'Save face'}</button>
        </div>
      </div>
    </Modal>
  )
}
