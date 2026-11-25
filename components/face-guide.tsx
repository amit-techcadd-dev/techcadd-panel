'use client'
// The face guide over the tablet's camera (attendance and face save): a box around the face, green when the face is
// fit to use, amber when it is found but not yet right (with what to do), nothing when no face is seen. The video is
// shown mirrored (like a mirror) and cropped to fill its frame (object-fit: cover), so the box is mapped the same way.
import { useEffect, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import type { Look } from '@/lib/face-id'

export type GuideTone = 'good' | 'warn' | 'none'
export const toneOf = (l: Look | null): GuideTone => (!l || !l.face ? 'none' : l.ok ? 'good' : 'warn')

export function FaceGuide({ look, video, label }: { look: Look | null; video: React.RefObject<HTMLVideoElement | null>; label?: string }) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = video.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [video])
  const tone = toneOf(look)
  if (!look?.box || !look.vw || !size.w) return null
  // object-fit: cover: the video is scaled to fill and centred; then mirrored
  const s = Math.max(size.w / look.vw, size.h / look.vh)
  const ox = (size.w - look.vw * s) / 2, oy = (size.h - look.vh * s) / 2
  const b = look.box
  const pad = 0.12
  const w = b.width * s * (1 + pad * 2), h = b.height * s * (1 + pad * 2.6)
  const left = size.w - (ox + (b.x + b.width) * s) - b.width * s * pad
  const top = oy + b.y * s - b.height * s * pad * 2
  const color = tone === 'good' ? '#22c55e' : '#f59e0b'
  return (
    <div aria-hidden style={{ position: 'absolute', left, top, width: w, height: h, border: `4px solid ${color}`, borderRadius: '42%', boxShadow: `0 0 0 3px ${color}55, 0 0 24px ${color}88`, transition: 'all 120ms linear', pointerEvents: 'none' }}>
      {(label || tone === 'good') && <span style={{ position: 'absolute', left: '50%', top: -34, transform: 'translateX(-50%)', whiteSpace: 'nowrap', background: color, color: tone === 'good' ? '#052e16' : '#1c1917', fontWeight: 700, fontSize: 15, padding: '4px 10px', borderRadius: 999, display: 'flex', gap: 4, alignItems: 'center' }}>
        {tone === 'good' && <CheckCircle2 size={15} />}{label ?? 'Face OK'}</span>}
    </div>
  )
}
