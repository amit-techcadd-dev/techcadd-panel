// Bulk Upload: what can be uploaded and every column each kind offers. Shared by the column picker (browser) and the
// importer (server). A kind's follow-ups repeat as numbered columns ("Follow-up 1 date", "Follow-up 2 date"…), as many
// as the person asks for. Headers are matched on their words, so order does not matter and "*" is ignored.

export type FieldType = 'text' | 'phone' | 'email' | 'date' | 'money' | 'pct' | 'yesno'
export type Field = { key: string; label: string; required?: boolean; group: string; hint: string; example: string; type?: FieldType; list?: ListName }
export type ListName = 'Courses' | 'Course categories' | 'Sources' | 'Class modes' | 'Payment modes' | 'Call statuses' | 'Lead statuses' | 'Admission statuses'
  | 'Not-joined reasons' | 'Lead categories' | 'Expense categories' | 'Staff' | 'Yes / No' | 'Roles' | 'Trainers' | 'Batches' | 'Genders' | 'Days' | 'Branches' | 'B2B partners'
export type Kind = 'calls' | 'leads' | 'web_leads' | 'college_leads' | 'b2b_leads' | 'transfers' | 'registrations' | 'student_details' | 'payments' | 'discounts' | 'expenses' | 'courses' | 'course_categories' | 'staff' | 'batches' | 'batch_members' | 'attendance'
/** `area`: where its "Bulk upload" tick sits; `needs`: the other ticks uploading it takes (what adding one by hand takes);
 *  `anyBranch`: rows say (or find) their own branch, so head office does not pick one to upload into. */
export type KindDef = { label: string; about: string; area: 'call' | 'enquiry' | 'weblead' | 'collegelead' | 'b2b' | 'registration' | 'transfer' | 'fee' | 'expense' | 'catalog' | 'user' | 'batch' | 'attendance'; needs: [string, string][]; fields: Field[]; followUps?: Field[]; dedupe: string; anyBranch?: boolean }

export const MAX_FOLLOW_UPS = 10
export const CALL_STATUSES = ['Will visit', 'In process', 'No plan', 'Visited', 'Dead lead']
export const LEAD_STATUSES = ['new', 'contacted', 'follow_up', 'demo', 'not_joined', 'dead']
export const ADMISSION_STATUSES = ['active', 'on_hold', 'discontinued', 'completed']

const person = (g = 'Person'): Field[] => [
  { key: 'first_name', label: 'First name', required: true, group: g, hint: 'The person’s first name.', example: 'Riya' },
  { key: 'last_name', label: 'Last name', group: g, hint: 'Surname.', example: 'Sharma' },
  { key: 'phone', label: 'Phone', required: true, group: g, type: 'phone', hint: '10-digit mobile number (+91 / 0 in front is fine). A number from another country: with its code, e.g. +971 501234567. The same number is the same person.', example: '9876500001' },
  { key: 'alt_phone', label: 'Alternate phone', group: g, type: 'phone', hint: 'Another number.', example: '' },
  { key: 'email', label: 'E-mail', group: g, type: 'email', hint: 'E-mail address.', example: 'riya@example.com' },
]
const course: Field[] = [
  { key: 'department', label: 'Course category', group: 'Course', list: 'Course categories', hint: 'The course category (department). Can be left out when the course is given.', example: 'CAD/CAM' },
  { key: 'course', label: 'Course', group: 'Course', list: 'Courses', hint: 'The course, exactly as on the Courses page.', example: 'AutoCAD' },
]

export const KINDS: Record<Kind, KindDef> = {
  calls: {
    needs: [['create', 'call']],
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
    needs: [['create', 'enquiry']],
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
  web_leads: {
    needs: [['assign', 'weblead']], area: 'weblead', anyBranch: true,
    label: 'Web leads', about: 'Website form leads (head office): each goes to its branch as if it came from the website, or to the branch named.',
    dedupe: 'A lead with the same website lead id, or the same phone from the same website on the same day, is skipped.',
    fields: [
      { key: 'website', label: 'Website', required: true, group: 'Website', hint: 'The website it came from (e.g. techcaddludhiana.com): it decides the branch.', example: 'techcaddludhiana.com' },
      { key: 'name', label: 'Name', required: true, group: 'Person', hint: 'As filled in the form.', example: 'Riya Sharma' },
      { key: 'phone', label: 'Phone', group: 'Person', type: 'phone', hint: '10-digit mobile: without it, it cannot be made a lead (kept in Web Leads).', example: '9876500001' },
      { key: 'email', label: 'E-mail', group: 'Person', type: 'email', hint: '', example: 'riya@example.com' },
      { key: 'course', label: 'Course', group: 'Form', hint: 'As written on the form (matched to a course by its name).', example: 'AutoCAD' },
      { key: 'location', label: 'Location', group: 'Form', hint: 'City or area: also used to find the branch.', example: 'Ludhiana' },
      { key: 'message', label: 'Message', group: 'Form', hint: '', example: 'Please call after 5 pm' },
      { key: 'date', label: 'Received on', group: 'Form', type: 'date', hint: 'DD-MM-YYYY (empty = today).', example: '15-10-2026' },
      { key: 'page', label: 'Page link', group: 'Website', hint: 'The page the form was on (https://…).', example: '' },
      { key: 'external_id', label: 'Website lead id', group: 'Website', hint: 'The form’s own id, if the website gives one: makes uploading again safe.', example: '' },
      { key: 'branch', label: 'Send to branch', group: 'Website', list: 'Branches', hint: 'Empty = the branch of the website / location (unmatched ones wait in Web Leads).', example: '' },
    ],
  },
  college_leads: {
    needs: [['import', 'collegelead']], area: 'collegelead', anyBranch: true,
    label: 'College leads', about: 'People from colleges: each goes to the branch you name, the branch of its college, or waits in College Leads for head office.',
    dedupe: 'A phone number this college already has is skipped.',
    fields: [
      { key: 'college', label: 'College', required: true, group: 'College', hint: 'The college’s name, as on College Leads. A new name is kept with the lead: add its site afterwards.', example: 'ABC College of Engineering' },
      { key: 'name', label: 'Name', required: true, group: 'Person', hint: '', example: 'Riya Sharma' },
      { key: 'phone', label: 'Phone', group: 'Person', type: 'phone', hint: '10-digit mobile: without it, it cannot be made a lead (kept in College Leads).', example: '9876500001' },
      { key: 'email', label: 'E-mail', group: 'Person', type: 'email', hint: '', example: 'riya@example.com' },
      { key: 'course', label: 'Course', group: 'Details', hint: 'What they are interested in.', example: 'AutoCAD' },
      { key: 'department', label: 'Department', group: 'Details', hint: '', example: 'Mechanical' },
      { key: 'year', label: 'Year / semester', group: 'Details', hint: '', example: '3rd year' },
      { key: 'location', label: 'Location', group: 'Details', hint: 'City or area: also used to find the branch.', example: 'Ludhiana' },
      { key: 'message', label: 'Remarks', group: 'Details', hint: '', example: '' },
      { key: 'branch', label: 'Send to branch', group: 'College', list: 'Branches', hint: 'Empty = the branch of the college / location (unmatched ones wait in College Leads).', example: '' },
    ],
  },
  b2b_leads: {
    needs: [['read', 'b2b']], area: 'b2b', anyBranch: true,
    label: 'B2B leads', about: 'Leads a B2B partner sent you (by e-mail, on paper…): they arrive in the B2B inbox in the partner’s name, with their commission %.',
    dedupe: 'A phone number the same partner already sent is skipped.',
    fields: [
      { key: 'partner', label: 'Partner', required: true, group: 'Partner', list: 'B2B partners', hint: 'The partner’s business name (or login e-mail), as on B2B Partners.', example: 'Bright Future Coaching' },
      { key: 'name', label: 'Name', required: true, group: 'Person', hint: 'Full name.', example: 'Riya Sharma' },
      { key: 'phone', label: 'Phone', required: true, group: 'Person', type: 'phone', hint: '10-digit mobile number.', example: '9876500001' },
      { key: 'email', label: 'E-mail', group: 'Person', type: 'email', hint: '', example: 'riya@example.com' },
      { key: 'course', label: 'Course interested in', group: 'Interest', list: 'Courses', hint: 'As on the Courses page (or written as the partner wrote it).', example: 'AutoCAD' },
      { key: 'qualification', label: 'Qualification', group: 'Interest', hint: 'e.g. 12th, B.Tech.', example: '12th' },
      { key: 'location', label: 'Location', group: 'Interest', hint: 'City or area.', example: 'Ludhiana' },
      { key: 'remarks', label: 'Remarks', group: 'Interest', hint: '', example: '' },
    ],
  },
  registrations: {
    needs: [['create', 'registration']],
    label: 'Students (registrations)', area: 'registration', about: 'Admitted students with their course, fees and what they have paid so far.',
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
  student_details: {
    needs: [['update', 'registration'], ['pii', 'registration']], area: 'registration',
    label: 'Student details (update)', about: 'Fill in or correct the details of students already registered: e-mail, date of birth, parents, address…',
    dedupe: 'Only the columns that are filled in change; empty cells keep what is there. A student is found by registration no.',
    fields: [
      { key: 'reg_no', label: 'Registration no.', required: true, group: 'Student', hint: 'The student’s registration number (new, or the old one uploaded).', example: 'TC/2026/0101' },
      { key: 'email', label: 'E-mail', group: 'Details', type: 'email', hint: 'Their portal login and where receipts go: one student per e-mail.', example: 'karan@example.com' },
      { key: 'alt_phone', label: 'Alternate phone', group: 'Details', type: 'phone', hint: '', example: '' },
      { key: 'guardian_phone', label: 'Guardian phone', group: 'Details', type: 'phone', hint: '', example: '9876500004' },
      { key: 'father_name', label: 'Father’s name', group: 'Details', hint: '', example: 'Rajesh Mehta' },
      { key: 'mother_name', label: 'Mother’s name', group: 'Details', hint: '', example: '' },
      { key: 'gender', label: 'Gender', group: 'Details', list: 'Genders', hint: 'male, female or other.', example: 'male' },
      { key: 'dob', label: 'Date of birth', group: 'Details', type: 'date', hint: 'DD-MM-YYYY.', example: '12-03-2004' },
      { key: 'address', label: 'Address', group: 'Details', hint: '', example: '12 Model Town, Ludhiana' },
    ],
  },
  transfers: {
    needs: [['create', 'transfer']], area: 'transfer',
    label: 'Transfer requests', about: 'Ask to move students of this branch to another branch for good; the other branch accepts or turns each down.',
    dedupe: 'A student with a transfer already waiting is skipped.',
    fields: [
      { key: 'reg_no', label: 'Registration no.', required: true, group: 'Transfer', hint: 'The student’s registration number (active or on hold).', example: 'TC/2026/0101' },
      { key: 'to_branch', label: 'To branch', required: true, group: 'Transfer', list: 'Branches', hint: 'The branch the student moves to.', example: 'Techcadd Jalandhar' },
      { key: 'reason', label: 'Reason', required: true, group: 'Transfer', hint: 'Why the student is moving (a few words).', example: 'Family moved to Jalandhar' },
    ],
  },
  payments: {
    needs: [['create', 'fee']],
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
  discounts: {
    needs: [['discount', 'fee']], area: 'fee',
    label: 'Fee discounts', about: 'Discounts given to registered students, each with its reason.',
    dedupe: 'A discount of the same amount and reason already given to the student is skipped.',
    fields: [
      { key: 'reg_no', label: 'Registration no.', required: true, group: 'Discount', hint: 'The student’s registration number.', example: 'TC/2026/0101' },
      { key: 'amount', label: 'Discount', required: true, group: 'Discount', type: 'money', hint: 'In rupees (not more than what is left to pay).', example: '2000' },
      { key: 'reason', label: 'Reason', required: true, group: 'Discount', hint: 'Why (at least 3 letters).', example: 'Sibling discount' },
    ],
  },
  expenses: {
    needs: [['create', 'expense']],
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
  courses: {
    needs: [['create', 'catalog']], area: 'catalog',
    label: 'Courses', about: 'The course list every enquiry, registration and batch picks from (a branch’s courses wait for head office).',
    dedupe: 'A course already in the category (same name, any capitals) is skipped.',
    fields: [
      { key: 'department', label: 'Course category', required: true, group: 'Course', list: 'Course categories', hint: 'As on the Course Categories page (upload new categories first).', example: 'CAD/CAM' },
      { key: 'title', label: 'Course name', required: true, group: 'Course', hint: 'The course’s name.', example: 'AutoCAD' },
      { key: 'fee', label: 'Fee', required: true, group: 'Course', type: 'money', hint: 'The course fee, in rupees.', example: '18000' },
      { key: 'weeks', label: 'Duration (weeks)', group: 'Course', hint: 'A whole number.', example: '12' },
      { key: 'skills', label: 'Skills / tools taught', group: 'Course', hint: 'Shown in internship letters.', example: 'AutoCAD 2D, 3D modelling' },
    ],
  },
  course_categories: {
    needs: [['create', 'catalog']], area: 'catalog',
    label: 'Course categories', about: 'The groups courses belong to (a branch’s categories wait for head office).',
    dedupe: 'A category with the same name (any capitals) is skipped.',
    fields: [
      { key: 'name', label: 'Category name', required: true, group: 'Category', hint: '', example: 'Civil CAD' },
      { key: 'remark', label: 'Remark', group: 'Category', hint: '', example: '' },
      { key: 'head', label: 'Category head', group: 'Category', hint: 'The instructor whose signature goes on its certificates (upload the signature on the page).', example: 'Er. Sandeep Singh' },
    ],
  },
  staff: {
    needs: [['create', 'user']], area: 'user',
    label: 'Staff', about: 'Staff logins with their roles. Nothing is e-mailed: send each their password from Users & Staff (Reset password).',
    dedupe: 'An e-mail that already has a login is skipped.',
    fields: [
      { key: 'name', label: 'Name', required: true, group: 'Staff', hint: 'Full name.', example: 'Simran Kaur' },
      { key: 'email', label: 'E-mail', required: true, group: 'Staff', type: 'email', hint: 'Their sign-in.', example: 'simran@example.com' },
      { key: 'phone', label: 'Phone', group: 'Staff', type: 'phone', hint: '10-digit mobile.', example: '9876500009' },
      { key: 'roles', label: 'Roles', required: true, group: 'Staff', list: 'Roles', hint: 'One role, or several separated by commas (e.g. Counselor, Telecaller). Never more than you hold yourself.', example: 'Counselor' },
    ],
  },
  batches: {
    needs: [['create', 'batch']], area: 'batch',
    label: 'Batches', about: 'Batches with their course, trainer, timings and (optionally) their students.',
    dedupe: 'A batch with the same name in the branch is skipped (its students are still added).',
    fields: [
      { key: 'name', label: 'Batch name', required: true, group: 'Batch', hint: 'e.g. AutoCAD Morning Nov.', example: 'AutoCAD Morning' },
      { key: 'department', label: 'Course category', group: 'Batch', list: 'Course categories', hint: 'Needed when no course is given.', example: 'CAD/CAM' },
      { key: 'course', label: 'Course', group: 'Batch', list: 'Courses', hint: 'As on the Courses page.', example: 'AutoCAD' },
      { key: 'trainer', label: 'Trainer', group: 'Batch', list: 'Trainers', hint: 'Name or e-mail.', example: '' },
      { key: 'start_date', label: 'Start date', group: 'Batch', type: 'date', hint: 'DD-MM-YYYY.', example: '01-11-2026' },
      { key: 'days', label: 'Days', group: 'Schedule', list: 'Days', hint: 'Mon-Sat, Mon-Fri, or days separated by commas (Mon, Wed, Fri).', example: 'Mon-Fri' },
      { key: 'start_time', label: 'Start time', group: 'Schedule', hint: '24-hour, e.g. 09:30.', example: '09:30' },
      { key: 'end_time', label: 'End time', group: 'Schedule', hint: '24-hour, e.g. 11:00.', example: '11:00' },
      { key: 'room', label: 'Room', group: 'Schedule', hint: '', example: 'Lab 2' },
      { key: 'capacity', label: 'Seats', group: 'Batch', hint: 'A whole number.', example: '20' },
      { key: 'students', label: 'Students (registration nos.)', group: 'Students', hint: 'Registration numbers separated by commas; each is put in the batch.', example: 'TC/2026/0101, TC/2026/0102' },
    ],
  },
  batch_members: {
    needs: [['members', 'batch']], area: 'batch',
    label: 'Students into batches', about: 'Put students into batches that already exist: one row per student.',
    dedupe: 'A student already in the batch is skipped.',
    fields: [
      { key: 'batch', label: 'Batch', required: true, group: 'Batch', list: 'Batches', hint: 'The batch name, as on the Students page.', example: 'AutoCAD Morning' },
      { key: 'reg_no', label: 'Registration no.', required: true, group: 'Batch', hint: 'The student’s registration number.', example: 'TC/2026/0101' },
    ],
  },
  attendance: {
    needs: [['create', 'attendance']], area: 'attendance',
    label: 'Attendance', about: 'Who came to which class: one row per student per day (earlier days need “Change attendance” to correct).',
    dedupe: 'A mark already the same is left as it is.',
    fields: [
      { key: 'batch', label: 'Batch', required: true, group: 'Class', list: 'Batches', hint: 'The batch name.', example: 'AutoCAD Morning' },
      { key: 'date', label: 'Date', required: true, group: 'Class', type: 'date', hint: 'DD-MM-YYYY (not in the future).', example: '03-11-2026' },
      { key: 'reg_no', label: 'Registration no.', required: true, group: 'Class', hint: 'A student of that batch.', example: 'TC/2026/0101' },
      { key: 'present', label: 'Present?', required: true, group: 'Class', type: 'yesno', list: 'Yes / No', hint: 'Yes or No (P / A also work).', example: 'Yes' },
      { key: 'topic', label: 'Topic', group: 'Class', hint: 'What was taught that day.', example: 'Layers and blocks' },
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
