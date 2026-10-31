// The columns a B2B partner's lead sheet has (the same as the portal's "Add lead" form).
export const PARTNER_COLUMNS = [
  { key: 'name', label: 'Name', required: true, hint: 'The person’s full name.', example: 'Riya Sharma' },
  { key: 'phone', label: 'Phone', required: true, hint: '10-digit mobile number.', example: '9876500001' },
  { key: 'email', label: 'E-mail', required: false, hint: '', example: 'riya@example.com' },
  { key: 'course', label: 'Course interested in', required: false, hint: 'Pick from the list (or write it).', example: 'AutoCAD' },
  { key: 'qualification', label: 'Qualification', required: false, hint: 'e.g. B.Tech, 12th.', example: '12th' },
  { key: 'location', label: 'Location', required: false, hint: 'City or area.', example: 'Ludhiana' },
  { key: 'remarks', label: 'Remarks', required: false, hint: 'Anything the institute should know.', example: 'Wants a weekend batch' },
] as const
const norm = (s: string) => s.toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
/** A header as written in a file -> its column key (or null). */
export const partnerHeaderKey = (h: string) => PARTNER_COLUMNS.find((c) => norm(c.label) === norm(h) || c.key === norm(h))?.key ?? null
