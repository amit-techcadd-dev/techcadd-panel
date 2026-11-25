'use client'
// A small text editor and its display, for tasks: **bold**, *italic*, "- " bullet lists and "1. " numbered lists, and
// web addresses as links. The text is kept as written (plain text with these marks) and shown by building React
// elements, never as HTML, so nothing typed can run on the page.
import { useRef } from 'react'
import { Bold, Italic, List, ListOrdered } from 'lucide-react'

/** Bold / italic / links inside one line. */
function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  const re = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<>"]+)/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const t = m[0]
    if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>)
    else if (t.startsWith('*')) out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>)
    else out.push(<a key={`${key}-${i++}`} href={t} target="_blank" rel="noreferrer noopener">{t}</a>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Shows text written with the editor: paragraphs, bullet and numbered lists, bold, italic, links. */
export function RichText({ text, style }: { text: string; style?: React.CSSProperties }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: React.ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    if (/^\s*[-*•]\s+/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, ''))
      blocks.push(<ul key={`u${i}`} style={{ margin: '4px 0', paddingLeft: 22 }}>{items.map((t, j) => <li key={j}>{inline(t, `u${i}-${j}`)}</li>)}</ul>)
    } else if (/^\s*\d+[.)]\s+/.test(l)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))
      blocks.push(<ol key={`o${i}`} style={{ margin: '4px 0', paddingLeft: 22 }}>{items.map((t, j) => <li key={j}>{inline(t, `o${i}-${j}`)}</li>)}</ol>)
    } else {
      blocks.push(l.trim() ? <p key={`p${i}`} style={{ margin: '3px 0' }}>{inline(l, `p${i}`)}</p> : <div key={`b${i}`} style={{ height: 6 }} />)
      i++
    }
  }
  return <div style={{ fontSize: 14, lineHeight: 1.5, ...style }}>{blocks}</div>
}

/** A text box with Bold, Italic, Bullet list and Numbered list buttons (they put the marks round the selection). */
export function RichTextEditor({ value, onChange, rows = 6, placeholder, maxLength = 8000 }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; maxLength?: number }) {
  const box = useRef<HTMLTextAreaElement>(null)
  const wrap = (mark: string) => {
    const el = box.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const sel = value.slice(a, b) || 'text'
    const next = value.slice(0, a) + mark + sel + mark + value.slice(b)
    onChange(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + mark.length, a + mark.length + sel.length) })
  }
  const list = (numbered: boolean) => {
    const el = box.current
    if (!el) return
    const a = value.lastIndexOf('\n', el.selectionStart - 1) + 1
    const bEnd = value.indexOf('\n', el.selectionEnd)
    const b = bEnd === -1 ? value.length : bEnd
    const lines = value.slice(a, b).split('\n').map((l, i) => `${numbered ? `${i + 1}. ` : '- '}${l.replace(/^\s*([-*•]|\d+[.)])\s+/, '')}`)
    const block = lines.join('\n')
    onChange(value.slice(0, a) + block + value.slice(b))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a, a + block.length) })
  }
  const btn = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <button type="button" className="filter-button icon-only" title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{icon}</button>
  )
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ display: 'flex', gap: 4 }}>
        {btn('Bold', <Bold size={14} />, () => wrap('**'))}
        {btn('Italic', <Italic size={14} />, () => wrap('*'))}
        {btn('Bullet list', <List size={14} />, () => list(false))}
        {btn('Numbered list', <ListOrdered size={14} />, () => list(true))}
      </div>
      <textarea ref={box} rows={rows} maxLength={maxLength} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
