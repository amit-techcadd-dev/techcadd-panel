'use client'
// Shows a fixed-size page (an A4 letter…) whole on a narrow screen: scaled down to the width there is, never up.
// Printing ignores it (the .fit-width rule in app/globals.css sets zoom back to 1 on paper).
import { useEffect, useRef, useState } from 'react'

/** width: the page's own width in CSS px (210 mm = 793.7 px). */
export function FitWidth({ width, children }: { width: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setZoom(Math.min(1, el.clientWidth / width))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])
  return (
    <div ref={box} className="fit-width-box">
      <div className="fit-width" style={{ ['--fit' as string]: zoom }}>{children}</div>
    </div>
  )
}
