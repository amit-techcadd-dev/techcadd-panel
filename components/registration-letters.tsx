'use client'
// A registration's internship letters, changeable after registering: which letters the student needs and from which
// template. Letters not issued yet follow the change; issued ones keep their wording.
import { useEffect, useState, useTransition } from 'react'
import { registrationLettersAction, setRegistrationLettersAction } from '@/app/actions'
import { Err, Modal } from '@/components/modal'
import type { TemplateRef } from '@/modules/letters/service'

type Letters = { offer: boolean; completion: boolean; offerTemplateId: string | null; completionTemplateId: string | null }

export function RegistrationLettersModal({ registrationId, title, onClose, onSaved }: { registrationId: string; title: string; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Letters | null>(null)
  const [templates, setTemplates] = useState<TemplateRef[]>([])
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    registrationLettersAction(registrationId).then((r) => {
      if (!r.ok) return setErr(r.error)
      setTemplates(r.data!.templates)
      setV(r.data!.letters ?? { offer: false, completion: false, offerTemplateId: null, completionTemplateId: null })
    })
  }, [registrationId])
  const rows: [keyof Letters, keyof Letters, string, TemplateRef['kind']][] = [['offer', 'offerTemplateId', 'Internship selection letter', 'internship_offer'], ['completion', 'completionTemplateId', 'Internship completion letter', 'internship_completion']]
  return (
    <Modal title={`Internship letters — ${title}`} onClose={onClose}>
      {!v ? <p className="section-hint">{err || 'Loading…'}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await setRegistrationLettersAction(registrationId, v); if (!r.ok) return setErr(r.error); onSaved() }) }}>
          <p className="section-hint">Which letters this student needs, and from which template. They are set up in Documents → Internship Requests (From registrations).</p>
          <div className="wl-form">
            {rows.map(([on, tpl, label, kind]) => (
              <div key={on} className="reg-field wide">
                <span className="reg-field-label">{label}</span>
                <div className="reg-seg" role="radiogroup" aria-label={label}>
                  <button type="button" role="radio" aria-checked={!v[on]} className={!v[on] ? 'on' : ''} onClick={() => setV({ ...v, [on]: false })}>No</button>
                  <button type="button" role="radio" aria-checked={!!v[on]} className={v[on] ? 'on' : ''} onClick={() => setV({ ...v, [on]: true })}>Yes</button>
                </div>
                {v[on] && <select className="reg-tpl" value={(v[tpl] as string | null) ?? ''} onChange={(e) => setV({ ...v, [tpl]: e.target.value || null })} aria-label={`${label} template`}>
                  {templates.filter((t) => t.kind === kind).map((t) => <option key={t.id ?? 'std'} value={t.id ?? ''}>{t.name}</option>)}
                </select>}
              </div>
            ))}
          </div>
          <Err msg={err} />
          <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button className="button primary" disabled={pending}>{pending ? 'Saving…' : 'Save'}</button></div>
        </form>
      )}
    </Modal>
  )
}
