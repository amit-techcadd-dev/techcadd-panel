/** Canonical phone key: last 10 digits (drops +91 / 0 prefixes, spaces, dashes). */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  return digits.length > 10 ? digits.slice(-10) : digits
}
export const isValidPhone = (raw: string) => normalizePhone(raw).length === 10
