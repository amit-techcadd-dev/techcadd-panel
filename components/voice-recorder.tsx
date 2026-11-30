'use client'
// A voice note from the microphone (tasks): Record -> Stop -> listen -> Send (or record again). Chrome / Android record
// WebM (Opus), iPhone / Safari MP4 (AAC); about 32 kbit/s, so 5 minutes is well under the 5 MB a task file may be.
import { useEffect, useRef, useState } from 'react'
import { Mic, Pause, Play, Send, Square, Trash2 } from 'lucide-react'

export const MAX_VOICE_SECS = 300
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const voiceLength = clock

function pickType() {
  if (typeof MediaRecorder === 'undefined') return null
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) if (MediaRecorder.isTypeSupported?.(t)) return t
  return ''
}

/** A recorded voice note as a file to upload (with its length). */
export type VoiceNote = { file: File; secs: number }

/**
 * The recorder. onSend: a note was recorded and the person pressed Send; with `keep` (a form that sends it later) as
 * soon as it is recorded, and onClear when it is removed.
 */
export function VoiceRecorder({ onSend, onClear, busy = false, keep = false, label = 'Record voice note' }: { onSend: (v: VoiceNote) => void | Promise<void>; onClear?: () => void; busy?: boolean; keep?: boolean; label?: string }) {
  const [state, setState] = useState<'idle' | 'rec' | 'done'>('idle')
  const [secs, setSecs] = useState(0)
  const [note, setNote] = useState<VoiceNote | null>(null)
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const started = useRef(0)

  const cleanup = () => { if (timer.current) clearInterval(timer.current); timer.current = null; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null }
  useEffect(() => () => { cleanup(); if (url) URL.revokeObjectURL(url) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setErr('')
    const type = pickType()
    if (type === null || !navigator.mediaDevices?.getUserMedia) return setErr('This browser cannot record: open the panel in Chrome or Safari.')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      stream.current = s
      const r = new MediaRecorder(s, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 })
      const parts: Blob[] = []
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
      r.onstop = () => {
        cleanup()
        const mime = (r.mimeType || type || 'audio/webm').split(';')[0]
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'
        const blob = new Blob(parts, { type: mime })
        const length = Math.max(1, Math.round((Date.now() - started.current) / 1000))
        if (!blob.size) { setState('idle'); return setErr('Nothing was recorded: try again.') }
        const v = { file: new File([blob], `voice-note-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`, { type: mime }), secs: length }
        setNote(v); setUrl(URL.createObjectURL(blob)); setState('done')
        if (keep) void onSend(v)
      }
      rec.current = r
      started.current = Date.now()
      setSecs(0); setState('rec')
      r.start(1000)
      timer.current = setInterval(() => {
        const n = Math.floor((Date.now() - started.current) / 1000)
        setSecs(n)
        if (n >= MAX_VOICE_SECS) r.state === 'recording' && r.stop()
      }, 250)
    } catch (e) {
      cleanup()
      const name = (e as { name?: string }).name
      setErr(name === 'NotAllowedError' ? 'The microphone is blocked: allow the microphone for this site in your browser, then try again.' : name === 'NotFoundError' ? 'No microphone found on this device.' : 'The microphone could not be started.')
    }
  }
  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop() }
  const discard = () => { if (url) URL.revokeObjectURL(url); setUrl(''); setNote(null); setState('idle'); onClear?.() }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {state === 'idle' && <div className="row-actions" style={{ justifyContent: 'flex-start' }}><button type="button" className="filter-button" disabled={busy} onClick={start}><Mic size={15} /> {label}</button></div>}
      {state === 'rec' && (
        <div className="row-actions" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
          <span className="text-red" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}><span style={{ width: 10, height: 10, borderRadius: 5, background: '#ef4444', animation: 'pulse 1s infinite' }} /> Recording {clock(secs)} / {clock(MAX_VOICE_SECS)}</span>
          <button type="button" className="button primary" onClick={stop}><Square size={14} /> Stop</button>
        </div>
      )}
      {state === 'done' && note && (
        <div className="row-actions" style={{ justifyContent: 'flex-start', alignItems: 'center', flexWrap: 'wrap' }}>
          <AudioNote src={url} secs={note.secs} />
          {!keep && <button type="button" className="button primary" disabled={busy} onClick={async () => { await onSend(note); discard() }}><Send size={14} /> {busy ? 'Sending…' : 'Send'}</button>}
          <button type="button" className="filter-button" disabled={busy} onClick={discard}><Trash2 size={14} /> {keep ? 'Remove' : 'Discard'}</button>
        </div>
      )}
      {err && <small className="text-red">{err}</small>}
    </div>
  )
}

/** A voice note in a task: the player, with its recorded length. */
export function VoicePlayer({ id, secs }: { id: string; secs: number | null }) {
  return <AudioNote src={`/task-files/${id}`} secs={secs} />
}

/**
 * Our own small player: play / pause, a bar to move along, and the time. The browser's recorder (Chrome, Android) does
 * not write a length into the file, so the built-in player shows 0:00 and cannot move along it; here the length comes
 * from the recording (secs), or from the file once the browser has worked it out.
 */
export function AudioNote({ src, secs }: { src: string; secs: number | null }) {
  const a = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  const [len, setLen] = useState<number>(secs ?? 0)
  const [err, setErr] = useState(false)
  const fixing = useRef(false)
  const onMeta = () => {
    const el = a.current
    if (!el) return
    if (Number.isFinite(el.duration) && el.duration > 0) return setLen(el.duration)
    // no length in the file: jumping far ahead makes the browser find the end, then back to the start
    fixing.current = true
    el.currentTime = 1e7
  }
  const onTime = () => {
    const el = a.current
    if (!el) return
    if (fixing.current) {
      fixing.current = false
      if (Number.isFinite(el.duration) && el.duration > 0) setLen(el.duration)
      el.currentTime = 0
      return
    }
    setAt(el.currentTime)
  }
  const toggle = async () => {
    const el = a.current
    if (!el) return
    setErr(false)
    if (el.paused) { try { await el.play() } catch { setErr(true) } } else el.pause()
  }
  const seek = (v: number) => { const el = a.current; if (el && len) { el.currentTime = v; setAt(v) } }
  const total = len || secs || 0
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '6px 12px 6px 6px', borderRadius: 999, background: '#f1f5f9', border: '1px solid #e2e8f0', maxWidth: '100%', minWidth: 0 }}>
      <audio ref={a} src={src} preload="metadata" onLoadedMetadata={onMeta} onDurationChange={() => { const el = a.current; if (el && Number.isFinite(el.duration) && el.duration > 0 && !fixing.current) setLen(el.duration) }}
        onTimeUpdate={onTime} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setAt(0) }} onError={() => setErr(true)} hidden />
      <button type="button" onClick={() => void toggle()} aria-label={playing ? 'Pause' : 'Play'}
        style={{ width: 32, height: 32, flex: 'none', borderRadius: 16, border: 0, display: 'grid', placeItems: 'center', background: '#4a4af4', color: '#fff', cursor: 'pointer' }}>
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" style={{ marginLeft: 2 }} />}
      </button>
      <input type="range" min={0} max={total || 1} step={0.1} value={Math.min(at, total || 1)} onChange={(e) => seek(Number(e.target.value))} aria-label="Position"
        style={{ width: 160, maxWidth: '40vw', accentColor: '#4a4af4', margin: 0 }} />
      <small style={{ fontVariantNumeric: 'tabular-nums', color: '#475569', whiteSpace: 'nowrap' }}>{clock(at)} / {clock(total)}</small>
      {err && <small className="text-red">could not play</small>}
    </span>
  )
}
