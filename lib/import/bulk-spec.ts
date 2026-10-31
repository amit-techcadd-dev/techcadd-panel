// Bulk Upload: what can be uploaded and every column each kind offers. Shared by the column picker (browser) and the
// importer (server). A kind's follow-ups repeat as numbered columns ("Follow-up 1 date", "Follow-up 2 date"…), as many
// as the person asks for. Headers are matched on their words, so order does not matter and "*" is ignored.

export type FieldType = 'text' | 'phone' | 'email' | 'date' | 'money' | 'pct' | 'yesno'
export type Field = { key: string; label: string; required?: boolean; group: string; hint: string; example: string; type?: FieldType; list?: ListName }
export type ListName = 'Courses' | 'Course categories' | 'Sources' | 'Class modes' | 'Payment modes' | 'Call statuses' | 'Lead statuses' | 'Admission statuses'
  | 'Not-joined reasons' | 'Lead categories' | 'Expense categories' | 'Staff' | 'Yes / No'
export type Kind = 'calls' | 'leads' | 'registrations' | 'payments' | 'expenses'
export type KindDef = { label: string; about: string; area: 'call' | 'enquiry' | 'registration' | 'fee' | 'expense'; fields: Field[]; followUps?: Field[]; dedupe: string }

export const MAX_FOLLOW_UPS = 10
export const CALL_STATUSES = ['Will visit', 'In process', 'No plan', 'Visited', 'Dead lead']
export const LEAD_STATUSES = ['new', 'contacted', 'follow_up', 'demo', 'not_joined', 'dead']
export const ADMISSION_STATUSES = ['active', 'on_hold', 'discontinued', 'completed']

const person = (g = 'Person'): Field[] => [
  { key: 'first_name', label: 'First name', required: true, group: g, hint: 'The person’s first name.', example: 'Riya' },
  { key: 'last_name', label: 'Last name', group: g, hint: 'Surname.', example: 'Sharma' },
  { key: 'phone', label: 'Phone', required: true, group: g, type: 'phone', hint: '10-digit mobile number (+91 / 0 in front is fine). The same number is the same person.', example: '9876500001' },
  { key: 'alt_phone', label: 'Alternate phone', group: g, type: 'phone', hint: 'Another number.', example: '' },
  { key: 'email', label: 'E-mail', group: g, type: 'email', hint: 'E-mail address.', example: 'riya@example.com' },
]
const course: Field[] = [
  { key: 'department', label: 'Course category', group: 'Course', list: 'Course categories', hint: 'The course category (department). Can be left out when the course is given.', example: 'CAD/CAM' },
  { key: 'course', label: 'Course', group: 'Course', list: 'Courses', hint: 'The course, exactly as on the Courses page.', example: 'AutoCAD' },
]

export const KINDS: Record<Kind, KindDef> = {
  calls: {
    label: 'Random calls', area: 'call', about: 'Phone calls from people who have not visited yet, with their follow-up calls.',
    dedupe: 'A call from the same phone number on the same day is skipped, so the same file can be uploaded again safely.',
    fields: [
      { key: 'call_date', label: 'Call date', group: 'Call', type: 'date', hint: 'The day of the call (DD-MM-YYYY). Empty = today.', example: '15-10-2026' },
      ...person('Caller'),
      { key: 'qualification', label: 'Qualification', group: 'Caller', hint: 'e.g. B.Tech, 12th.', example: 'B.Tech' },
      { key: 'college', label: 'College / school', group: 'Caller', hint: 'Where they study.', example: 'GNDEC' },
      ...course,
      { key: 'proposed_fee', label: 'Fee offered', group: 'Course', type: 'money', hint: 'The fee talked about, in rupees.', example: '25000' },
      { key: 'status', label: 'Status', group: 'Call', list: 'Call statuses', hint: 'Where the call stands now (after the follow-ups): Will visit, In process, No plan, Visited or Dead lead.', example: 'Will visit' },
      { key: 'interest_pct', label: 'Interest %', group: 'Call', type: 'pct', hint: 'How interested, 0 to 100 (empty = not asked).', example: '70' },
      { key: 'expected_visit_date', label: 'Expected visit date', group: 'Call', type: 'date', hint: 'Needed when the status is “Will visit”.', example: '20-10-2026' },
      { key: 'dead_reason', label: 'Why dead', group: 'Call', hint: 'Needed when the status is “Dead lead”.', example: '' },
      { key: 'call_remark', label: 'What the caller said', group: 'Call', hint: 'Their words.', example: 'Asked about weekend batch' },
      { key: 'remarks', label: 'Remarks', group: 'Call', hint: 'Your own note.', example: '' },
      { key: 'follow_up_date', label: 'Next follow-up date', group: 'Call', type: 'date', hint: 'When to call again (after the follow-ups below, if any).', example: '22-10-2026' },
      { key: 'lead_category', label: 'Lead category', group: 'Call', list: 'Lead categories', hint: 'As on the Lead Categories page.', example: '' },
      { key: 'staff', label: 'Received by', group: 'Call', list: 'Staff', hint: 'The staff member who took the call (name or e-mail). Empty = you.', example: '' },
    ],
    followUps: [
      { key: 'date', label: 'date', required: true, group: 'Follow-ups', type: 'date', hint: 'The day of this follow-up call.', example: '18-10-2026' },
      { key: 'status', label: 'status', group: 'Follow-ups', list: 'Call statuses', hint: 'The status after this call (empty = In process).', example: 'In process' },
      { key: 'remark', label: 'what they said', group: 'Follow-ups', hint: 'What the caller said this time.', example: 'Will confirm on Monday' },
      { key: 'interest_pct', label: 'interest %', group: 'Follow-ups', type: 'pct', hint: '0 to 100.', example: '' },
      { key: 'next', label: 'next date', group: 'Follow-ups', type: 'date', hint: 'Next follow-up date (empty = the next follow-up’s date).', example: '' },
      { key: 'staff', label: 'by', group: 'Follow-ups', list: 'Staff', hint: 'Who made this call (name or e-mail). Empty = you.', example: '' },
    ],
  },
  leads: {
    label: 'Leads & enquiries', area: 'enquiry', about: 'Leads (not visited yet) and visited enquiries, with their status and follow-up calls.',
    dedupe: 'A row with a reference number already uploaded is skipped; without one, the same phone on the same date is skipped.',
    fields: [
      { key: 'ref', label: 'Reference no.', group: 'Lead', hint: 'Your own number for this lead (old system). Makes uploading the same file again safe.', example: 'ENQ-001' },
      { key: 'date', label: 'Date', group: 'Lead', type: 'date', hint: 'The day the lead came in (DD-MM-YYYY). Empty = today.', example: '15-08-2026' },
      ...person(),
      { key: 'source', label: 'Source', group: 'Lead', list: 'Sources', hint: 'Where the lead came from.', example: 'Social Media' },
      ...course,
      { key: 'class_mode', label: 'Class mode', group: 'Course', list: 'Class modes', hint: 'Online / offline…', example: 'Offline' },
      { key: 'course_fee', label: 'Course fee', group: 'Course', type: 'money', hint: 'The full fee, in rupees.', example: '30000' },
      { key: 'proposed_fee', label: 'Fee offered', group: 'Course', type: 'money', hint: 'The discounted fee offered, in rupees (not more than the course fee).', example: '25000' },
      { key: 'visited', label: 'Visited?', group: 'Lead', type: 'yesno', list: 'Yes / No', hint: 'Yes = came to the branch (an enquiry); No or empty = a lead.', example: 'No' },
      { key: 'interest_pct', label: 'Interest %', group: 'Lead', type: 'pct', hint: '0 to 100 (empty = not asked).', example: '60' },
      { key: 'location', label: 'Location', group: 'Lead', hint: 'Where they live.', example: 'Ludhiana' },
      { key: 'lead_category', label: 'Lead category', group: 'Lead', list: 'Lead categories', hint: 'As on the Lead Categories page.', example: '' },
      { key: 'call_remark', label: 'What they said', group: 'Lead', hint: 'Their words on the first call.', example: 'Wants a weekend batch' },
      { key: 'status', label: 'Status', group: 'Lead', list: 'Lead statuses', hint: 'new, contacted, follow_up, demo, not_joined or dead (admitted students go in “Registrations”). Set after the follow-ups.', example: 'follow_up' },
      { key: 'not_joined_reason', label: 'Not-joined reason', group: 'Lead', list: 'Not-joined reasons', hint: 'When the status is not_joined.', example: '' },
      { key: 'follow_up_date', label: 'Next follow-up date', group: 'Lead', type: 'date', hint: 'When to call again.', example: '05-10-2026' },
      { key: 'expected_join_date', label: 'Expected joining date', group: 'Lead', type: 'date', hint: 'When they may join.', example: '' },
      { key: 'staff', label: 'Assigned to', group: 'Lead', list: 'Staff', hint: 'The counselor / telecaller it belongs to (name or e-mail). Empty = you.', example: '' },
      { key: 'remarks', label: 'Remarks', group: 'Lead', hint: 'Your own note.', example: '' },
    ],
    followUps: [
      { key: 'date', label: 'date', required: true, group: 'Follow-ups', type: 'date', hint: 'The day of this follow-up call.', example: '20-08-2026' },
      { key: 'remark', label: 'what they said', group: 'Follow-ups', hint: 'What the person said this time.', example: 'Will visit on Saturday' },
      { key: 'interest_pct', label: 'interest %', group: 'Follow-ups', type: 'pct', hint: '0 to 100.', example: '' },
      { key: 'next', label: 'next date', group: 'Follow-ups', type: 'date', hint: 'Next follow-up date (empty = the next follow-up’s date).', example: '' },
      { key: 'staff', label: 'by', group: 'Follow-ups', list: 'Staff', hint: 'Who made this call (name or e-mail). Empty = you.', example: '' },
    ],
  },
  registrations: {
    label: 'Registrations (admissions)', area: 'registration', about: 'Admitted students with their course, fees and what they have paid so far.',
    dedupe: 'A row with an old registration number already uploaded is skipped.',
    fields: [
      { key: 'legacy_reg_no', label: 'Old registration no.', required: true, group: 'Admission', hint: 'The registration number from your old records (each student once). A new number is given too.', example: 'TC/2026/0101' },
      ...person('Student'),
      { key: 'guardian_phone', label: 'Guardian phone', group: 'Student', type: 'phone', hint: 'Parent’s number.', example: '9876500004' },
      { key: 'father_name', label: 'Father’s name', group: 'Student', hint: '', example: 'Rajesh Mehta' },
      { key: 'dob', label: 'Date of birth', group: 'Student', type: 'date', hint: 'DD-MM-YYYY.', example: '12-03-2004' },
      { key: 'address', label: 'Address', group: 'Student', hint: '', example: '12 Model Town, Ludhiana' },
      { ...course[0], required: true, hint: 'The course category (department).' }, course[1],
      { key: 'class_mode', label: 'Class mode', group: 'Course', list: 'Class modes', hint: 'Online / offline…', example: 'Offline' },
      { key: 'enrollment_date', label: 'Admission date', required: true, group: 'Admission', type: 'date', hint: 'DD-MM-YYYY.', example: '01-07-2026' },
      { key: 'total_fee', label: 'Total fee', required: true, group: 'Fees', type: 'money', hint: 'The fee agreed, in rupees.', example: '30000' },
      { key: 'paid_to_date', label: 'Paid so far', group: 'Fees', type: 'money', hint: 'Everything already paid, in rupees (kept as the opening balance).', example: '12000' },
      { key: 'next_due_date', label: 'Next installment date', group: 'Fees', type: 'date', hint: 'Needed when fees are left.', example: '10-10-2026' },
      { key: 'next_due_amount', label: 'Next installment amount', group: 'Fees', type: 'money', hint: 'In rupees.', example: '9000' },
      { key: 'status', label: 'Status', group: 'Admission', list: 'Admission statuses', hint: 'active, on_hold, discontinued or completed (empty = active).', example: 'active' },
      { key: 'remarks', label: 'Remarks', group: 'Admission', hint: '', example: '' },
    ],
  },
  payments: {
    label: 'Fee payments', area: 'fee', about: 'Payments received from registered students: a receipt is made for each.',
    dedupe: 'A payment of the same amount from the same student on the same day (and the same transaction no.) is skipped.',
    fields: [
      { key: 'reg_no', label: 'Registration no.', required: true, group: 'Payment', hint: 'The student’s registration number (new, or the old one uploaded).', example: 'TC/2026/0101' },
      { key: 'paid_on', label: 'Paid on', required: true, group: 'Payment', type: 'date', hint: 'DD-MM-YYYY (an earlier day needs “Back-date payments”).', example: '05-10-2026' },
      { key: 'amount', label: 'Amount', required: true, group: 'Payment', type: 'money', hint: 'In rupees.', example: '5000' },
      { key: 'mode', label: 'Mode of payment', required: true, group: 'Payment', list: 'Payment modes', hint: 'Cash, UPI…', example: 'Cash' },
      { key: 'txn_ref', label: 'Transaction no.', group: 'Payment', hint: 'UPI / bank reference.', example: '' },
      { key: 'remark', label: 'Remark', group: 'Payment', hint: 'Needed when less than the installment is paid.', example: '' },
      { key: 'next_date', label: 'Next installment date', group: 'Payment', type: 'date', hint: 'Needed when fees are left after this payment.', example: '05-11-2026' },
      { key: 'next_amount', label: 'Next installment amount', group: 'Payment', type: 'money', hint: 'In rupees.', example: '5000' },
    ],
  },
  expenses: {
    label: 'Expenses', area: 'expense', about: 'Money spent (rent, salaries, bills…); proof can be added to each afterwards.',
    dedupe: 'An expense with the same date, category, amount and remark is skipped.',
    fields: [
      { key: 'date', label: 'Date', required: true, group: 'Expense', type: 'date', hint: 'DD-MM-YYYY.', example: '01-10-2026' },
      { key: 'category', label: 'Category', required: true, group: 'Expense', list: 'Expense categories', hint: 'As on the Expenses page.', example: 'Rent' },
      { key: 'other', label: 'What was it (Other)', group: 'Expense', hint: 'Needed when the category is “Other”.', example: '' },
      { key: 'amount', label: 'Amount', required: true, group: 'Expense', type: 'money', hint: 'In rupees.', example: '15000' },
      { key: 'remark', label: 'Remark', required: true, group: 'Expense', hint: 'What the money was for.', example: 'October rent' },
      { key: 'paid_to', label: 'Paid to', group: 'Expense', hint: 'Landlord, vendor…', example: 'Landlord' },
      { key: 'mode', label: 'Mode of payment', group: 'Expense', list: 'Payment modes', hint: 'Cash, UPI…', example: 'Bank transfer' },
    ],
  },
}

/** The label of follow-up n's column (1-based): "Follow-up 2 date". */
export const fuLabel = (n: number, f: Field) => `Follow-up ${n} ${f.label}`

/** The columns of a sample: the chosen fields (required ones always) and n follow-ups (all their columns). */
export function sampleColumns(kind: Kind, chosen: readonly string[], followUps: number): { key: string; field: Field; label: string }[] {
  const d = KINDS[kind]
  const cols = d.fields.filter((f) => f.required || chosen.includes(f.key)).map((f) => ({ key: f.key, field: f, label: f.label }))
  const n = d.followUps ? Math.max(0, Math.min(MAX_FOLLOW_UPS, Math.floor(followUps))) : 0
  for (let i = 1; i <= n; i++) for (const f of d.followUps!) if (f.required || chosen.includes(`fu_${f.key}`)) cols.push({ key: `fu${i}_${f.key}`, field: f, label: fuLabel(i, f) })
  return cols
}

/** A header as written in a file -> a column key of this kind (or null when unknown). */
export function headerKey(kind: Kind, header: string): string | null {
  const norm = (s: string) => s.toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9%]+/g, ' ').trim()
  const h = norm(header)
  if (!h) return null
  const d = KINDS[kind]
  const f = d.fields.find((x) => norm(x.label) === h || x.key.replace(/_/g, ' ') === h)
  if (f) return f.key
  const m = h.match(/^follow up (\d{1,2}) (.+)$/)
  if (m && d.followUps) {
    const n = Number(m[1]), g = d.followUps.find((x) => norm(x.label) === m[2] || x.key.replace(/_/g, ' ') === m[2])
    if (g && n >= 1 && n <= MAX_FOLLOW_UPS) return `fu${n}_${g.key}`
  }
  return null
}
