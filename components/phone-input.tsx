'use client'
// A phone number with its country: the dialling code drop-down (India first, chosen by default) and the number.
// Its value is one string, as modules/people/phone.ts reads and saves it: an Indian number as typed ("98765 43210"),
// another country's as "+971 501234567". Works controlled (value + onChange) or in a plain form (name: a hidden input
// carries the whole number). A "+44 ..." or "0044 ..." typed in the box picks its country by itself.
import { useRef, useState, type InputHTMLAttributes } from 'react'
import { DIAL_CODES } from '@/lib/countries'
import { INDIA, splitPhone } from '@/modules/people/phone'

/** The value as the drop-down and the box show it. An Indian number stays as it was typed. */
function toField(v: string | null | undefined): { code: string; text: string } {
  const t = (v ?? '').trim()
  if (/^(\+|00)/.test(t)) {
    const s = splitPhone(t)
    if (s.code !== INDIA) return { code: s.code, text: s.number }
  }
  return { code: INDIA, text: v ?? '' }
}
const join = (code: string, text: string) => (code === INDIA || !text.trim() ? text : `+${code} ${text.trim()}`)

// a 10-digit Indian mobile, with or without +91 / 0; another country: 6 to 14 digits (spaces and dashes allowed)
const INDIAN_MOBILE = '(\\+?91[\\s\\-]?|0)?[6-9][0-9]{9}'
const FOREIGN = '[0-9][0-9\\s\\-]{4,17}[0-9]'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'pattern'> & {
  value?: string | null
  defaultValue?: string | null
  onChange?: (v: string) => void
  /** check it in the browser as a mobile number (an Indian one starts 6-9) */
  strict?: boolean
}

export function PhoneInput({ value, defaultValue, onChange, name, strict, disabled, placeholder, title, className, ...rest }: Props) {
  const [f, setF] = useState(() => toField(value ?? defaultValue))
  // the latest country and number at once: a draft brought back sets the drop-down and the box one right after the other
  const now = useRef(f)
  const [seen, setSeen] = useState(value)
  // a value set from outside (a draft brought back, the form emptied): show it
  if (value !== undefined && value !== seen) {
    setSeen(value)
    if ((value ?? '') !== join(f.code, f.text)) { const g = toField(value); now.current = g; setF(g) }
  }
  const put = (code: string, text: string) => {
    // "+971 50..." or "0044 ..." typed or pasted in the box: its country goes in the drop-down
    if (/^\s*(\+|00)/.test(text)) { const g = toField(text); if (g.code !== INDIA) { code = g.code; text = g.text } }
    now.current = { code, text }
    setF({ code, text })
    const v = join(code, text)
    setSeen(v)
    onChange?.(v)
  }
  const india = f.code === INDIA
  return (
    <span className={`phone-input${className ? ` ${className}` : ''}`}>
      <select aria-label="Country code" value={f.code} disabled={disabled} onChange={(e) => put(e.target.value, now.current.text)} title={DIAL_CODES.find((c) => c.code === f.code)?.label}>
        {DIAL_CODES.map((c) => <option key={c.code} value={c.code}>+{c.code} {c.label.replace(/ \(\+\d+\)$/, '')}</option>)}
      </select>
      <input {...rest} type="tel" inputMode="tel" disabled={disabled} value={f.text} onChange={(e) => put(now.current.code, e.target.value)}
        placeholder={india ? placeholder ?? '10-digit mobile' : 'Number without the country code'}
        pattern={strict ? (india ? INDIAN_MOBILE : FOREIGN) : undefined}
        title={title ?? (india ? '10-digit mobile number' : 'The number without the country code')} />
      {name && <input type="hidden" name={name} value={join(f.code, f.text)} />}
    </span>
  )
}
