import type { HTMLAttributes, ReactNode } from 'react'

const num = (n: number) => n.toLocaleString('en-IN')

/**
 * One card of a `.table-summary` row. With a filter on, `value` is the count for what the list shows and `of` is the
 * number without any filter ("12" with "of 1,234" under it); with no filter, leave `of` out and only the number shows.
 * `format` turns a number into text (₹ for money); it is used for both numbers.
 */
export function Stat({ value, of, label, tone, format = num, ...rest }: {
  value: number | string
  of?: number | string | null
  label: ReactNode
  /** class of the big number, e.g. text-green */
  tone?: string
  format?: (n: number) => ReactNode
} & Omit<HTMLAttributes<HTMLDivElement>, 'children'>) {
  return (
    <div {...rest}>
      <strong className={tone}>{typeof value === 'number' ? format(value) : value}</strong>
      <Of v={of} format={format} />
      <span>{label}</span>
    </div>
  )
}

/** The small "of 1,234" line alone, for a card built by hand (e.g. one that is also a button). Nothing when `v` is empty. */
export function Of({ v, format = num }: { v?: number | string | null; format?: (n: number) => ReactNode }) {
  return v == null ? null : <small className="stat-of">of {typeof v === 'number' ? format(v) : v}</small>
}

/**
 * Picks a card's numbers: `cards('active')` gives `{ value, of }` for <Stat {...cards('active')} />.
 * `now` is the recount for the current search and filters (null/undefined when nothing is filtered, or before it arrives);
 * a key missing from `now` is not a count of the list and keeps the plain original number.
 */
export function cardCounts<S extends object>(original: S, now?: Partial<S> | null) {
  return <K extends keyof S>(k: K): { value: S[K]; of?: S[K] } =>
    now && now[k] !== undefined ? { value: now[k] as S[K], of: original[k] } : { value: original[k] }
}
