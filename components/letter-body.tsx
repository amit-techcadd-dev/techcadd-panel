// A letter on techcadd letterhead (A4 portrait): logo, reference and date, then the filled template.
// Pure rendering: used by the print page and by the template editor's live preview.
import { toBlocks, type Inline } from '@/lib/letters/render'

const Line = ({ parts }: { parts: Inline[] }) => (
  <>{parts.map((p, i) => (p.missing ? <mark key={i} className="lt-missing" title="Fill this in on the intern's details">{p.text}</mark> : p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}</>
)

export function LetterBody({ text }: { text: string }) {
  return (
    <div className="lt-body">
      {toBlocks(text).map((b, i) => {
        if (b.type === 'h1') return <h1 key={i}><Line parts={b.lines[0]} /></h1>
        if (b.type === 'h2') return <h2 key={i}><Line parts={b.lines[0]} /></h2>
        if (b.type === 'p') return <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Line parts={l} /></span>)}</p>
        if (b.type === 'ol') return <ol key={i}>{b.items.map((it, j) => <li key={j}><Line parts={it} /></li>)}</ol>
        return <ul key={i}>{b.items.map((it, j) => <li key={j}><Line parts={it} /></li>)}</ul>
      })}
    </div>
  )
}

export function LetterSheet({ text, refNo, date, draft, cancelled }: { text: string; refNo: string; date: string; draft?: boolean; cancelled?: boolean }) {
  // On the company letterhead (public/letterhead.jpg, from the official letterhead PDF). When printing, the letterhead
  // is repeated on every page and the empty table head / foot rows keep the text clear of its header and footer.
  return (
    <article className="lt-sheet">
      <img className="lt-bg" src="/letterhead.jpg" alt="" aria-hidden />
      <table className="lt-flow">
        <thead><tr><td><div className="lt-sp-top" /></td></tr></thead>
        <tfoot><tr><td><div className="lt-sp-bot" /></td></tr></tfoot>
        <tbody><tr><td>
          <div className="lt-ref"><span>Ref. {refNo}</span><span>Date: {date}</span></div>
          <LetterBody text={text} />
        </td></tr></tbody>
      </table>
      {(draft || cancelled) && <div className="lt-stamp">{cancelled ? 'CANCELLED' : 'DRAFT — NOT ISSUED'}</div>}
    </article>
  )
}
