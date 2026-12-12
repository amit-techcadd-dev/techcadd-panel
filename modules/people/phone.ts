// Phone numbers. An Indian number is kept as its 10 digits (as it always was: +91 / 0 in front, spaces and dashes are
// dropped). A number from another country is written with its dialling code in front, "+971 501234567" (the country
// drop-down of components/phone-input.tsx writes it so; a typed "+44 ..." or "0044 ..." is read the same way).
// Anything without + or 00 in front is Indian, so old numbers and imports read exactly as before.
import { isDialCode } from '@/lib/countries'

export const INDIA = '91'

/** The error shown for a number that is not one. Says "10-digit" (the Indian rule), and how to give a foreign number. */
export const PHONE_ERROR = 'Enter a 10-digit mobile number (for a number outside India, pick its country code)'

/** A number as { code: the country's dialling code, number: the digits after it }. Indian: the last 10 digits. */
export function splitPhone(raw: string | null | undefined): { code: string; number: string } {
  const t = (raw ?? '').trim()
  let d = t.replace(/\D/g, '')
  if (/^(\+|00)/.test(t)) {
    if (t.startsWith('00')) d = d.slice(2)
    // dialling codes are prefix-free: the first 1, 2 or 3 digits that are a code are the code
    for (const n of [1, 2, 3]) {
      const code = d.slice(0, n)
      if (!isDialCode(code)) continue
      if (code === INDIA) break
      return { code, number: d.slice(n).replace(/^0+/, '') } // "+44 (0)7911 ...": the trunk 0 is not dialled from abroad
    }
  }
  return { code: INDIA, number: d.length > 10 ? d.slice(-10) : d }
}

const foreignOk = (s: { code: string; number: string }) => s.number.length >= 6 && s.code.length + s.number.length <= 15 // E.164: at most 15 digits

/**
 * The key a number is matched on (the same number is the same person). Indian: the last 10 digits, as before.
 * Foreign: "+" and all its digits ("+971501234567"), so it can never be taken for an Indian number.
 */
export function normalizePhone(raw: string): string {
  const s = splitPhone(raw)
  return s.code === INDIA ? s.number : `+${s.code}${s.number}`
}

/** A number as it is saved and shown: Indian 10 digits, or "+971 501234567". Empty stays empty. */
export function formatPhone(raw: string | null | undefined): string {
  const s = splitPhone(raw)
  if (!s.number) return ''
  return s.code === INDIA ? s.number : `+${s.code} ${s.number}`
}

/** A phone number at all: 10 digits for India; a known country code and 6+ digits for another country. */
export const isValidPhone = (raw: string | null | undefined) => {
  const s = splitPhone(raw)
  return s.code === INDIA ? s.number.length === 10 : foreignOk(s)
}

/**
 * A real mobile number: Indian 10 digits starting 6-9, not one digit repeated; a foreign one as isValidPhone, not one
 * digit repeated. Used for leads typed by strangers (website forms) and the staff's own numbers.
 */
export const isMobile = (raw: string | null | undefined) => {
  if (!raw) return false
  const s = splitPhone(raw)
  if (s.code !== INDIA) return foreignOk(s) && !/^(\d)\1+$/.test(s.number)
  // More than one number typed in the box (e.g. "98xxxxxxxx / 97xxxxxxxx") is not one mobile number.
  if (raw.replace(/\D/g, '').length > 12) return false
  return /^[6-9]\d{9}$/.test(s.number) && !/^(\d)\1{9}$/.test(s.number)
}
