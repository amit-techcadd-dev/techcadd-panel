// SSOT for "who may do what". Roles are DATA (table `roles`, edited by a super admin on the Roles & permissions
// screen); this file defines the catalog of permissions and the DEFAULT roles that seed that table.
// Every server action checks can()/assertCan() against the actor's live permissions; the UI only hides.

export const RESOURCES = [
  'branch', 'user', 'role', 'catalog', 'setting',
  'call', 'enquiry', 'lead', 'weblead', 'registration', 'document', 'reglink', 'transfer', 'share', 'fee', 'receipt',
  'batch', 'attendance', 'assessment', 'teaching', 'certificate', 'internship', 'report', 'audit',
  'expense', 'b2b', 'helpdesk', 'announcement', 'template', 'overdue', 'branchmail', 'recycle', 'broadcast', 'event', 'certdesign', 'printing', 'campus', 'collegelead', 'lettertemplate', 'classrating', 'masterclass',
  'staff', 'task', 'weeklyreport', 'kiosk', 'payroll',
] as const
export type Resource = (typeof RESOURCES)[number]
/** Every kind of tick. Each area offers only the ones that make sense for it (SPEC below). */
export const ACTIONS = [
  'read', 'pii', 'money', 'idproof', 'all', 'create', 'update', 'followup', 'fee', 'status', 'backdate', 'members', 'trainer', 'plan', 'discount', 'request',
  'approve', 'reject', 'complete', 'clear', 'assign', 'activate', 'staff', 'roles', 'password', 'numbering', 'refund', 'cancel', 'print', 'campaigns',
  'security', 'integrations', 'letters', 'categories', 'budget', 'import', 'maintenance', 'payout', 'commission', 'export', 'restore', 'delete', 'course',
  'channels', 'whatsapp', 'sms', 'details', 'reqreg', 'take', 'holiday', 'standin', 'present', 'times', 'leave', 'correct', 'attendance', 'online',
  'modeonline', 'modeoffline', 'modehybrid',
] as const
export type Action = (typeof ACTIONS)[number]
export type Perm = `${Resource}:${Action}`

// What each area is, and each tick in it: [the short label on the tick, what it allows in plain words (the "i" button)].
// Drives the Roles & Permissions grid. A tick never shows another area's data: seeing money, personal details or ID
// scans has its own tick wherever they appear (lists, popups, exports).
type Spec = { label: string; about: string; actions: Partial<Record<Action, [string, string]>> }
const SPEC: Record<Resource, Spec> = {
  branch: { label: 'Branches', about: 'The institute branches (centres) and their set-up.', actions: {
    read: ['See', 'Open the branch list and see branch details and set-up.'],
    create: ['Add', 'Set up a new branch.'],
    update: ['Edit details', 'Change a branch’s name, address, contacts, website and certificate code.'],
    activate: ['Activate & send logins', 'Switch a branch on once it is set up, and e-mail its staff their logins (again).'],
    staff: ['Share staff', 'Let staff of one branch work in another, set their home branch and whether they see everything or only their own work.'],
    numbering: ['Registration numbers', 'Set the format and the next number of a branch’s registration numbers.'],
    delete: ['Delete', 'Delete a branch set up by mistake (only one with no staff or records; it waits 30 days in the Recycle Bin).'],
  } },
  user: { label: 'Users & staff', about: 'The staff logins of the branch and the roles each person holds.', actions: {
    read: ['See', 'See the list of staff, their roles and contacts.'],
    create: ['Add', 'Add a staff member and give them a login (and make a student’s portal login).'],
    update: ['Edit details', 'Change a staff member’s name, phone and e-mail.'],
    roles: ['Change roles', 'Give or take away roles (never more than you hold yourself).'],
    password: ['Reset passwords', 'Send a staff member a new password.'],
    status: ['Switch logins off / on', 'Stop a staff login working (and switch it back on).'],
    export: ['Download list', 'Download the staff list (Excel / CSV).'],
    import: ['Bulk upload', 'Add many staff logins at once from an Excel / CSV sheet (Bulk Upload); nothing is e-mailed, send each their password with “Reset passwords”.'],
    delete: ['Delete', 'Delete a staff login (it waits 30 days in the Recycle Bin).'],
  } },
  role: { label: 'Roles & permissions', about: 'This screen: the roles and what each one may do.', actions: {
    read: ['See', 'Open this screen and see every role.'],
    update: ['Create & edit roles', 'Create, rename and delete roles, and change their ticks.'],
  } },
  catalog: { label: 'Courses & lists', about: 'Courses, course and lead categories, and the pick-lists used in forms.', actions: {
    read: ['See', 'See courses and lists. Needed to fill most forms.'],
    create: ['Add', 'Add courses and course categories (a branch’s wait for head office to approve them).'],
    update: ['Edit', 'Edit courses, their skills and the lead categories.'],
    approve: ['Approve', 'Approve or reject the courses and categories branches ask for.'],
    export: ['Download list', 'Download the course list (Excel / CSV).'],
    import: ['Bulk upload', 'Add many courses and course categories at once from an Excel / CSV sheet (Bulk Upload); a branch’s wait for head office.'],
    delete: ['Delete', 'Delete a course, or a course or lead category nothing uses (they wait 30 days in the Recycle Bin).'],
  } },
  setting: { label: 'Settings & rules', about: 'How the panel works for every branch.', actions: {
    update: ['Edit rules', 'Change the business rules (minimum first payment, reminders, attendance needed…).'],
    security: ['Sign-in security', 'See the sign-in history, block or trust addresses and unlock locked accounts.'],
    integrations: ['E-mail, WhatsApp & connections', 'Set up the e-mail, WhatsApp and SMS senders, scheduled jobs, webhooks and API keys.'],
    channels: ['Branch channels', 'Choose for each branch whether its e-mail, WhatsApp and SMS go through head office’s settings or the branch’s own server or account (Settings → Branch channels).'],
    letters: ['Letter companies & signatures', 'Keep the letter companies (changing them is for head office) and the signatures printed on certificates and letters. The wording of the letters has its own ticks: Letter templates.'],
    maintenance: ['Maintenance mode', 'Switch the whole panel to maintenance (head office): everyone else, staff, trainers and students, sees the maintenance page; certificate verification (link or QR) keeps working.'],
  } },
  call: { label: 'Random calls', about: 'Phone calls from people who are not yet an enquiry.', actions: {
    read: ['See', 'See the call log.'],
    create: ['Log calls', 'Log a new call.'],
    update: ['Edit', 'Edit a logged call.'],
    followup: ['Follow up', 'Record follow-up calls and the next follow-up date.'],
    export: ['Download list', 'Download the call log (Excel / CSV).'],
    import: ['Bulk upload', 'Upload many random calls at once from an Excel / CSV sheet, with their follow-ups (Bulk Upload). Also needs “Add” (and “Follow up” for follow-ups).'],
    restore: ['Restore', 'Bring back a deleted call (Logs).'],
    delete: ['Delete', 'Delete a call logged by mistake (it waits 30 days in the Recycle Bin).'],
  } },
  enquiry: { label: 'Leads & enquiries', about: 'People who asked about a course (leads), and those who visited (enquiries).', actions: {
    read: ['See', 'See leads and enquiries.'],
    create: ['Add', 'Add a lead or an enquiry.'],
    update: ['Edit details', 'Edit a lead’s name, phone, source and course.'],
    fee: ['Set fees', 'Set the course fee and the fee offered to a lead (the discount talked about).'],
    followup: ['Follow up', 'Record follow-ups and the next follow-up date.'],
    status: ['Change status', 'Move a lead on: contacted, demo, joined, not joined or dead.'],
    reqreg: ['Request registration', 'Ask a counselor to register a student this person brought in (the “Request registration” button on a lead). The admission then counts for this person in Team Progress, not for the counselor.'],
    export: ['Download list', 'Download leads and enquiries (Excel / CSV).'],
    import: ['Bulk upload', 'Upload many leads and enquiries at once from an Excel / CSV sheet, with their follow-ups and status (Bulk Upload). Nothing is sent to them.'],
    restore: ['Restore', 'Bring back a deleted lead (Logs).'],
    delete: ['Delete', 'Delete a lead or enquiry not registered yet, from any list (it waits 30 days in the Recycle Bin).'],
  } },
  lead: { label: 'Lead distribution', about: 'Sharing leads out to telecallers, and each telecaller’s own queue.', actions: {
    read: ['Work own queue', 'Work the leads given to this person (My Leads).'],
    assign: ['Hand out leads', 'Share leads out among telecallers and counselors.'],
    take: ['Take leads', 'Take a lead nobody holds yet from the Leads page (the “Take” button): it goes into this person’s My Leads to call and follow up, and counts for them.'],
  } },
  weblead: { label: 'Website leads', about: 'Forms sent on the institute websites.', actions: {
    read: ['See', 'Open Web Leads and see the website leads of this branch (head office: of every website).'],
    update: ['Edit', 'Correct a website lead’s details.'],
    assign: ['Send to a branch', 'Send a website lead that has no branch yet to a branch.'],
    export: ['Download list', 'Download the website leads (Excel / CSV).'],
    import: ['Bulk upload', 'Upload many website leads at once from an Excel / CSV sheet (head office, Bulk Upload): each goes to its branch as if it came from the website; nothing is sent.'],
    delete: ['Delete', 'Delete a spam or duplicate website lead.'],
  } },
  registration: { label: 'Admissions', about: 'Admitted students and their admission records.', actions: {
    read: ['See students', 'See students: name, registration number, course, status and dates. Not their fees, Aadhaar or documents (those have their own ticks).'],
    pii: ['See personal details', 'See a student’s Aadhaar, parents, address and other phone numbers.'],
    money: ['See their fees', 'See total fees, paid and balance next to students (lists, the View popup, transfers, certificates, exports).'],
    create: ['Admit / register', 'Register a new student (from an enquiry, a call, a registration link or directly).'],
    update: ['Edit admission', 'Edit an admission: class mode, project certificate, internship letters.'],
    details: ['Edit student details', 'Correct a student’s name, date of birth, gender, mobile and e-mail (parents’ names, address and other numbers also need “See personal details”). A certificate already issued shows the corrected name at once: same number, same link and QR.'],
    course: ['Change course', 'Move a student to another course: the fees become the new course’s fee less the same discount; what was paid stays paid.'],
    status: ['Hold / discontinue', 'Put a student on hold, discontinue them, or make them active again from hold.'],
    backdate: ['Change dates', 'Change the registration, joining and end dates (back-dating).'],
    approve: ['Re-activate', 'Make a discontinued student active again.'],
    complete: ['Mark completed', 'Mark a course completed by hand, with a reason.'],
    export: ['Download list', 'Download the student list (Excel / CSV; fees only with “See their fees”).'],
    import: ['Bulk upload', 'Upload many admissions at once from an Excel / CSV sheet, with the fees already paid (Bulk Upload).'],
    delete: ['Delete', 'Delete a registration with a reason: its payments are cancelled, and it waits 30 days in the Recycle Bin before it goes for good with them.'],
    // Class mode: which students this role sees. None ticked (or all three) = every student, as before.
    modeonline: ['Only these modes: Online', 'Tick one or more of the three class modes to show this role only those students (here Online) — in lists, search, fees and classes. With none of the three ticked, every student shows. Together with “Online students” in Batches, the Online students of every branch show.'],
    modeoffline: ['Only these modes: Offline', 'Show this role the Offline (classroom) students. See “Only these modes: Online”.'],
    modehybrid: ['Only these modes: Hybrid', 'Show this role the Hybrid students. See “Only these modes: Online”.'],
  } },
  document: { label: 'Student documents', about: 'Files kept with a registration: photo, marksheets, ID proof, payment proofs.', actions: {
    read: ['See', 'See and open a student’s documents (not ID proofs).'],
    idproof: ['See ID proofs', 'Open Aadhaar and other ID-proof scans.'],
    create: ['Upload', 'Upload documents to a registration.'],
    delete: ['Delete', 'Delete a document (a payment proof also needs “Reverse wrong entries” in Fees).'],
  } },
  reglink: { label: 'Registration links', about: 'A one-time link sent to a student, who fills in their own details; the counselor then adds the course and the fees.', actions: {
    read: ['See requests', 'See the registration requests students sent with a link.'],
    create: ['Make links', 'Make a registration link, take it back, and register a student from their request.'],
  } },
  transfer: { label: 'Transfer requests', about: 'Request Transfer: a student moving to another branch for good (registration, fees still due, installments, documents and login move once accepted, never before).', actions: {
    read: ['See', 'Open Transfer Requests and see the students moving in and out (their balance only with “See their fees”).'],
    create: ['Request Transfer', 'Ask to move one of this branch’s students to another branch, and cancel the request while it waits.'],
    approve: ['Accept / turn down', 'Accept or turn down a student another branch is moving here (their fees and login come with them).'],
    assign: ['Assign a trainer', 'Put a student who came in by transfer into a batch, and so with its trainer.'],
    export: ['Download list', 'Download the transfers (Excel / CSV).'],
    import: ['Bulk upload', 'Ask to transfer many students at once from an Excel / CSV sheet (Bulk Upload); the other branch still accepts each one.'],
    delete: ['Delete', 'Delete a transfer request that was not accepted (it waits 30 days in the Recycle Bin).'],
  } },
  share: { label: 'Class requests', about: 'Request Class: a student of one branch taking some classes in another (their registration number and fees do not change).', actions: {
    read: ['See', 'Open Class Requests and see the students sent out for classes and hosted.'],
    create: ['Request Class', 'Ask another branch to take one of this branch’s students for some classes.'],
    approve: ['Accept / turn down', 'Accept or turn down a student another branch asks this branch to teach.'],
    assign: ['Assign a trainer', 'Put an accepted student into one of this branch’s batches, and so with its trainer.'],
    delete: ['Delete', 'Delete a class request the student is not attending now (it waits 30 days in the Recycle Bin).'],
  } },
  fee: { label: 'Fees', about: 'Student fees, dues, payments and discounts.', actions: {
    read: ['See fees & dues', 'Open Fees and Collections: what each student has paid and still owes.'],
    create: ['Take payments', 'Record a payment (and the next installment date).'],
    backdate: ['Back-date payments', 'Record a payment on an earlier date than today.'],
    discount: ['Give discounts', 'Give a discount (with a reason).'],
    request: ['Ask for fee changes', 'Ask accounts to change a student’s total fees or plan.'],
    plan: ['Change plans', 'Change a student’s payment plan (installments).'],
    update: ['Change total fees', 'Change a student’s total fees, and approve or reject fee-change requests.'],
    clear: ['Check fees (remarks)', 'Check the fees taken (accounts) and raise remarks on anything wrong.'],
    approve: ['Reverse wrong entries', 'Reverse a payment entered by mistake.'],
    refund: ['Refunds', 'Record money given back to a student.'],
    export: ['Download list', 'Download the fees list (Excel / CSV).'],
    import: ['Bulk upload', 'Upload many fee payments at once from an Excel / CSV sheet (Bulk Upload): receipts are made, no proof files are asked for.'],
  } },
  receipt: { label: 'Receipts', about: 'Payment receipts.', actions: {
    read: ['See', 'See the receipts of a payment.'],
    print: ['Print / download', 'Print or download receipts and paper slips (PDF).'],
  } },
  batch: { label: 'Batches', about: 'Batches (class groups) and their class days.', actions: {
    read: ['See', 'See batches (a trainer: their own).'],
    all: ['Every batch', 'Work on every batch of the branch (teaching, attendance, marks), not only one’s own.'],
    online: ['Online students', 'Manage online students and their batches across all branches: see, create and run batches for online students at any centre.'],
    create: ['Add batches', 'Create new batches.'],
    update: ['Edit batches', 'Change a batch’s name, days, time and room.'],
    members: ['Add / remove students', 'Put students in a batch or take them out.'],
    trainer: ['Set the trainer', 'Choose a batch’s trainer, or ask another branch for one.'],
    delete: ['Delete', 'Delete a batch (it waits 30 days in the Recycle Bin; attendance stays).'],
    import: ['Bulk upload', 'Add many batches, and put many students into batches, from an Excel / CSV sheet (Bulk Upload).'],
    details: ['Trainers overview', 'The Trainers page and the students cards on the dashboard: how many students are total, active, online, on hold and taking classes; each trainer’s students (online / offline), classes taken, and each student’s syllabus %, attendance % and flags. With "Online students" only: the online students of every branch.'],
  } },
  attendance: { label: 'Attendance', about: 'Daily student attendance.', actions: {
    read: ['See', 'See attendance.'],
    create: ['Mark', 'Mark attendance (today, or a day not marked yet; the same day it can be corrected).'],
    update: ['Change earlier days', 'Change attendance already marked on an earlier day.'],
    all: ['Mark in other trainers’ batches', 'Mark attendance and tick the syllabus in a batch one does not teach. Without it only the batch’s trainer (or the stand-in of that day) marks them; the academic managers see them in Class Management. Head office only by default.'],
    import: ['Bulk upload', 'Mark the attendance of many students and days at once from an Excel / CSV sheet (Bulk Upload).'],
    holiday: ['Holidays', 'Mark a day as a holiday (no class) for a batch, the whole branch or every branch, with a remark: it is not a class day, so it does not count in anyone’s attendance.'],
    standin: ['Stand-in trainer', 'When a batch’s trainer is away, pick another trainer to take that day’s class, with a remark: they mark that day’s attendance and topics.'],
  } },
  classrating: { label: 'Class ratings', about: 'The stars (and remarks) students give each day’s class from their portal.', actions: {
    read: ['See class ratings', 'See the stars and remarks students give their classes (Class Ratings page and the dashboard tile). Trainers are not given this by default: it is how head office and the branch manager hear about the classes.'],
    details: ['Ratings on the Trainers page', 'On the Trainers page, see each student’s class rating (average stars, and ratings under 4) and each trainer’s average. Does not open the Class Ratings page.'],
  } },
  masterclass: { label: 'Master classes', about: 'Special classes (a title, an instructor, a date and time) for the students a filter picks: by branch, course and trainer. Students see them in their portal and press “I’m interested” to book a seat.', actions: {
    read: ['See', 'Open Master Classes: the classes, who they are for and the students who booked a seat (names, registration no, branch, course; phone numbers need “Personal details” under Registrations).'],
    create: ['Add', 'Make a master class and pick its students (head office: any branches; a branch: its own students).'],
    update: ['Edit', 'Change a master class, its students filter, close or reopen its booking.'],
    delete: ['Remove', 'Take a master class down (it waits 30 days in the Recycle Bin).'],
    whatsapp: ['Send WhatsApp', 'Send the master class invitation on WhatsApp (AiSensy) to every student it is for (each student gets it once per class).'],
  } },
  assessment: { label: 'Tests, marks & capstone', about: 'Grades, tests with marks, and the capstone project.', actions: {
    read: ['See', 'See grades and marks.'],
    create: ['Give marks', 'Add grades, create tests and enter marks (with the answer-sheet photo).'],
    approve: ['Approve capstone', 'Sign off a student’s capstone project.'],
    delete: ['Delete tests', 'Delete a test and its marks (it waits 30 days in the Recycle Bin).'],
  } },
  teaching: { label: 'Teaching', about: 'Classes, the syllabus, notes and students’ project help.', actions: {
    read: ['Is a trainer', 'Open My Classes and Project Help, and count as a trainer in the trainer lists.'],
    create: ['Teach', 'Tick the syllabus taught, share notes and offer project help.'],
    approve: ['Approve syllabus', 'Approve the syllabus changes branches send (head office).'],
    delete: ['Manage others’ notes & tests', 'Change or delete notes and tests other trainers shared (everyone may their own).'],
  } },
  certificate: { label: 'Certificates', about: 'Course and project certificates: request, accounts clears the fees, then it is issued.', actions: {
    read: ['See', 'See students’ certificates and requests (their fees only with “See their fees”).'],
    create: ['Request', 'Request a certificate for a student.'],
    clear: ['Clear fees', 'Confirm the student’s fees are cleared (accounts). Someone who can both request and clear skips the accounts step.'],
    approve: ['Issue', 'Issue a course or project certificate, and correct it (course name, tools, dates, hours) until it is printed.'],
    update: ['Correct after printing', 'Head office: correct a certificate already printed (locked) - course name, tools, issue date, course dates, hours. Same number and QR link; print it again.'],
    reject: ['Reject', 'Turn down a certificate request (with a reason).'],
    export: ['Download list', 'Download the students’ certificate list (Excel / CSV).'],
    delete: ['Revoke', 'Revoke a certificate already issued.'],
  } },
  internship: { label: 'Internship letters', about: 'Internship selection letters and completion certificates.', actions: {
    read: ['See', 'See interns and their letters.'],
    create: ['Add interns', 'Add an intern (or set one up from a registration) and ask for the completion certificate.'],
    update: ['Edit interns', 'Change an intern’s details before the letters are issued.'],
    approve: ['Issue letters', 'Issue the selection letter and the completion certificate.'],
    cancel: ['Cancel', 'Cancel an internship.'],
    delete: ['Delete', 'Delete an internship with no letter issued (it waits 30 days in the Recycle Bin).'],
  } },
  lettertemplate: { label: 'Letter templates', about: 'The wording of the internship letters, for every branch. Letters already issued keep their wording.', actions: {
    read: ['See', 'Open Letter Templates and read the templates of each company.'],
    create: ['Add', 'Make a new template, starting from the company’s Standard wording.'],
    update: ['Edit', 'Change a template’s wording and name, and put a company’s Standard back to the built-in wording.'],
    delete: ['Delete', 'Delete a named template (it waits 30 days in the Recycle Bin). Students who used it get the Standard.'],
  } },
  b2b: { label: 'B2B partners', about: 'Businesses that send leads for a commission: their logins, their leads (sent to a branch from the B2B inbox), their students and their payouts. Every branch’s.', actions: {
    read: ['See', 'Open B2B Partners: the partners, their leads, students, earnings and payouts.'],
    create: ['Onboard partners', 'Add a business partner and give them their login (the password is shown once).'],
    update: ['Edit partners', 'Change a partner’s details and commission %, reset their password, switch them off.'],
    assign: ['Send leads to a branch', 'Send a partner’s lead from the B2B inbox to a branch (it becomes a lead there, source B2B), or turn it down.'],
    payout: ['Record payouts', 'Record what is paid to a partner, with its proof (the amount due goes down).'],
    commission: ['Commission %', 'Set the default commission % partners earn on what their students pay (Settings → B2B).'],
    import: ['Bulk upload', 'Upload many leads at once for a partner from an Excel / CSV sheet (they arrive in the B2B inbox with the partner’s %).'],
    export: ['Download', 'Download the B2B leads, the partners with their figures and the payouts (Excel / CSV / PDF).'],
  } },
  expense: { label: 'Expenses', about: 'Money going out of the branch (rent, salaries, bills…), with its proof. Collections minus expenses = net profit.', actions: {
    read: ['See', 'Open Expenses: each expense, its category, amount, remark and proof; and the net profit next to the collection (dashboard, Collections, Graphs; with Reports → “See money”).'],
    create: ['Add', 'Add an expense and upload its proof (bill, receipt).'],
    update: ['Edit', 'Change an expense and add or remove its proof.'],
    delete: ['Delete', 'Delete an expense entered by mistake (it waits 30 days in the Recycle Bin).'],
    export: ['Download', 'Download the expenses (Excel / CSV).'],
    import: ['Bulk upload', 'Upload many expenses at once from an Excel / CSV sheet (Bulk Upload); proof can be added to each afterwards.'],
    budget: ['Set budgets', 'Set the monthly budget of each expense category (a branch: its own; head office: every branch). Everyone who sees expenses is warned at 80% and when a budget is passed.'],
    categories: ['Categories', 'Keep the list of expense categories every branch picks from (head office).'],
  } },
  report: { label: 'Dashboard & reports', about: 'The dashboard numbers, the reports and the graphs.', actions: {
    read: ['See', 'See the dashboard, reports and graphs: leads, admissions, students (money only with “See money”).'],
    money: ['See money', 'See fees collected, dues and money by branch, course and payment mode.'],
    staff: ['See staff performance', 'Open a staff member from Users & Staff: their leads, admissions, sent to the RM team, classes, syllabus, project help and students, for any month (money only with “See money”, ratings only with “See class ratings”).'],
    export: ['Download', 'Download reports and leaderboards (Excel / CSV).'],
  } },
  audit: { label: 'Logs', about: 'The record of who did what, and when.', actions: {
    read: ['See', 'See the logs (and deleted leads and calls, to restore them).'],
    export: ['Download', 'Download the logs (Excel / CSV).'],
  } },
  helpdesk: { label: 'Help desk & tickets', about: 'Students’ questions from the portal, and staff’s internal tickets.', actions: {
    read: ['See', 'Open the Help Desk and see the branch’s tickets.'],
    update: ['Answer & close', 'Answer tickets and close them.'],
    assign: ['Assign', 'Give a ticket to someone and change its priority.'],
    export: ['Download list', 'Download the tickets (Excel / CSV).'],
    delete: ['Delete', 'Delete tickets and students’ project-help requests (they wait 30 days in the Recycle Bin).'],
  } },
  announcement: { label: 'Announcements', about: 'Notices on the students’ notice board.', actions: {
    read: ['See', 'Open Announcements and see the notices.'],
    create: ['Post', 'Post and pin notices for the branch’s students.'],
    delete: ['Remove', 'Take a notice down (it waits 30 days in the Recycle Bin).'],
  } },
  template: { label: 'Message templates', about: 'The wording of the e-mails the panel sends and ready-made announcements.', actions: {
    read: ['See', 'Open Message Templates.'],
    update: ['Edit', 'Change the wording for this branch (head office: for every branch).'],
  } },
  overdue: { label: 'Overdue escalations', about: 'Leads and fees past their date go up to the branch manager, then to head office.', actions: {
    read: ['Receive escalations', 'Receive what is escalated to the branch manager: counts on the dashboard and bell, and the morning e-mail.'],
  } },
  branchmail: { label: 'Branch e-mail & messaging', about: 'The branch’s own mail server, WhatsApp and SMS accounts, so its messages go out from the branch (where head office has put that channel on the branch’s own).', actions: {
    update: ['Set up e-mail', 'Set up and change the branch e-mail.'],
    whatsapp: ['Set up WhatsApp', 'Set up and change the branch’s own WhatsApp account (AiSensy or Meta), when head office has put the branch on its own WhatsApp.'],
    sms: ['Set up SMS', 'Set up and change the branch’s own SMS account (MSG91), when head office has put the branch on its own SMS.'],
  } },
  recycle: { label: 'Recycle Bin', about: 'Deleted records wait here 30 days. Everyone sees what they deleted.', actions: {
    read: ['See the branch’s', 'See everything deleted in the branch (not only one’s own).'],
    update: ['Restore', 'Restore a deleted record (a staff login also needs “Edit details” in Users).'],
    delete: ['Delete for good', 'Remove a deleted record now (head office).'],
  } },
  broadcast: { label: 'Bulk WhatsApp', about: 'WhatsApp campaigns sent to many students or leads at once.', actions: {
    read: ['See', 'Open Bulk WhatsApp and see what was sent.'],
    create: ['Send', 'Send a campaign to students or leads picked by a filter.'],
    campaigns: ['Set up campaigns', 'List the campaigns made in AiSensy so they can be sent (head office).'],
  } },
  event: { label: 'Seminars & workshops', about: 'Events with a public sign-up link and QR code, an optional quiz and e-mailed certificates.', actions: {
    read: ['See', 'See events, who signed up, quiz scores and certificates.'],
    create: ['Create', 'Create an event: details, quiz and certificate design.'],
    update: ['Edit / open / close', 'Change an event, open or close its sign-ups, and resend certificates.'],
    export: ['Download', 'Download the people who signed up (Excel / CSV).'],
    delete: ['Delete', 'Delete an event nobody signed up for (it waits 30 days in the Recycle Bin).'],
  } },
  certdesign: { label: 'Certificate designs', about: 'Certificate designs made on the canvas, used by events.', actions: {
    read: ['See', 'See the designs and preview them.'],
    update: ['Design', 'Create and edit designs on the canvas (a branch: its own; head office: every one).'],
  } },
  campus: { label: 'Campus Connect', about: 'The colleges’ portal: their accounts, activity bookings, the calendar, placement drives, the catalogue and reports. Every branch’s.', actions: {
    read: ['See', 'Open Campus Connect: colleges, their contacts, bookings, the calendar, feedback and reports.'],
    staff: ['Accounts', 'Verify, turn down or block people who signed up on the open link, make TPO / college staff logins and reset their passwords.'],
    approve: ['Approve bookings', 'Approve, confirm, reject or reschedule a college’s booking request.'],
    assign: ['Assign the team', 'Choose the branch and the trainer or coordinator for a booking.'],
    complete: ['Mark completed', 'Mark a confirmed activity as done and record how many students attended.'],
    update: ['Colleges', 'Add and edit colleges, approve changes to their profile, choose their relationship manager and answer their messages.'],
    create: ['Publish', 'Publish placement drives, catalogue programmes, documents and notices to colleges.'],
    plan: ['Calendar', 'Close dates (holidays, trainers away) and set how many activities can run in a day.'],
    export: ['Download', 'Download the colleges and the bookings (Excel / CSV / PDF).'],
    delete: ['Delete colleges', 'Permanently delete a college that never really started, such as a test or a mistake. One with active logins, live or completed bookings or placement drives cannot be deleted.'],
  } },
  collegelead: { label: 'College leads', about: 'People from colleges: quiz and seminar sign-ups, open-link sign-ups and leads added by hand, each with its college and site.', actions: {
    read: ['See', 'Open College Leads: the branch’s (head office: every one), with their college, site and quiz result.'],
    create: ['Add', 'Add a college lead or a college site by hand.'],
    update: ['Edit', 'Correct a college lead as it arrived, and change a site’s details.'],
    assign: ['Send to a branch', 'Send a waiting college lead to a branch, where it becomes a Lead (head office).'],
    import: ['Bulk upload', 'Upload many college leads at once from an Excel / CSV sheet (head office).'],
    delete: ['Delete', 'Delete a college lead that is spam or a duplicate, while it is not a Lead yet.'],
    export: ['Download', 'Download the college leads (Excel / CSV / PDF).'],
  } },
  printing: { label: 'Certificate printing', about: 'Print Certificates: every certificate issued, waiting to be printed.', actions: {
    read: ['See the queue', 'See what is waiting to be printed and what was printed (when, by whom).'],
    update: ['Download to print', 'Download a certificate to print; the download marks it printed.'],
    complete: ['Mark printed', 'Mark certificates printed without downloading them (printed elsewhere): the ones picked, or every one waiting.'],
  } },
  staff: { label: 'HR: employees & attendance', about: 'Employees (each one a panel login with an HR profile: code, card, shift, joining date), staff attendance from the card readers and the kiosk, leaves and the HR rules. Everyone sees and does their own (My HR) without any tick.', actions: {
    read: ['See', 'Open Employees, Staff Attendance and Leaves: every employee of the branch, their cards, shifts, in / out times, deductions and leave balances.'],
    create: ['Add employees', 'Add an employee: make their login (or pick a staff member who has one) and their HR profile.'],
    roles: ['Any role for new employees', 'When adding an employee, give them any staff role (counselor, trainer, accountant, branch manager…), not only Employee. Never Super Admin.'],
    update: ['Edit employees', 'Change an employee’s code, designation, department, shift, special-day shifts and card (assign a tapped card).'],
    assign: ['Card readers', 'Approve, rename, switch off and remove the card readers (ESP32) of the branch, and clear unknown cards.'],
    approve: ['Approve leaves', 'Approve or turn down leave applications, and apply a leave for someone.'],
    present: ['Mark present', 'Mark an employee Present on a leave or absent day. A remark saying why is always asked for and kept.'],
    members: ['Team groups', 'Make groups of the branch’s people (a team, a department, a shift) with a lead, and change who is in them. Everyone sees the groups; “All members” is built in.'],
    pii: ['See personal details', 'See and change employees’ personal details (date of birth, gender, blood group, address, emergency contact) and their documents (offer letter, ID, certificates). Never shown to anyone without this tick.'],
    correct: ['Approve corrections', 'Approve or turn down the attendance corrections employees ask for in My HR (a day they forgot to tap, the reader was off); approving writes the times they gave. Nobody decides their own.'],
    times: ['Edit in / out times', 'Change or clear anyone’s recorded check-in and check-out times (with a remark). Head office by default.'],
    leave: ['Leave allowance', 'Set the paid leaves a year (the branch’s and one employee’s).'],
    plan: ['Weekly off & holidays', 'Choose the branch’s weekly off days and keep its holiday list (those days are never Absent).'],
    export: ['Download', 'Download the attendance sheets (Excel / CSV).'],
    delete: ['Switch off', 'Switch an employee’s HR profile off (they leave): their card stops working and they drop out of attendance; their history stays. Their login is managed in Users & Staff.'],
    attendance: ['View attendance', 'See the Staff Attendance page: check-in, check-out times, shifts, late minutes and deductions. No other HR access (employees, leaves, payroll).'],
  } },
  task: { label: 'Tasks', about: 'Tasks given from one person to another. Everyone sees the tasks given to them and by them; who may give tasks to whom follows the task chart.', actions: {
    read: ['See every task', 'See all the tasks of the branch, not only one’s own.'],
    assign: ['Give tasks to anyone', 'Give a task to anyone in the branch (head office: anyone), whatever the task chart says.'],
    plan: ['Task chart', 'Tick who may give tasks to whom (A → B, B → C, managers to each other).'],
  } },
  weeklyreport: { label: 'Weekly reports', about: 'Everyone with an HR profile writes a short report each week: what was done, what is next, what is in the way.', actions: {
    read: ['See everyone’s', 'See every weekly report of the branch and who has not written theirs.'],
    approve: ['Review', 'Mark reports as seen and add a comment for the person.'],
  } },
  payroll: { label: 'Payroll', about: 'Salaries and the monthly payroll: each employee’s salary, the month’s pay worked out from staff attendance (absent days, unpaid leave, half / short days, late days), a bonus or deduction, then locked; locking releases the payslips (each employee sees their own in My HR without any tick). Salaries and pay are never shown with any other tick.', actions: {
    read: ['See payroll', 'Open Payroll: every salary of the branch, each month’s payroll and its payslips.'],
    update: ['Salaries', 'Set an employee’s salary (basic, HRA, allowances, PF, ESI, professional tax, TDS) and the branch’s payroll rules (how a day’s pay is worked out, late days that cost half a day).'],
    create: ['Prepare payroll', 'Make or recalculate a month’s draft payroll from attendance, add a bonus or a deduction (advance, fine) to a payslip, and delete a draft.'],
    approve: ['Lock payroll', 'Lock a month’s payroll: nothing changes any more and every employee can see and download their payslip.'],
    cancel: ['Unlock payroll', 'Unlock a locked month to correct it (the payslips are taken back from the employees until it is locked again). Head office by default.'],
    export: ['Download', 'Download the month’s payroll sheet (CSV) for the bank / accounts.'],
  } },
  kiosk: { label: 'Attendance kiosk', about: 'The shared screen at the entrance (/attendance): an employee types their code or card number, the camera takes their picture and the location is recorded.', actions: {
    create: ['Run the kiosk', 'This login opens the attendance kiosk and marks check-in / check-out for the employees of its branch. Give it only to the kiosk’s own login.'],
  } },
}
/** The short label of each tick (the Roles & Permissions grid). */
export const CATALOG = Object.fromEntries(RESOURCES.map((r) => [r, { label: SPEC[r].label, actions: Object.fromEntries(Object.entries(SPEC[r].actions).map(([a, v]) => [a, v![0]])) }])) as Record<Resource, { label: string; actions: Partial<Record<Action, string>> }>
/** Plain-words explanation of each area and each tick (the "i" buttons on the Roles & permissions screen). */
export const PERM_HELP = Object.fromEntries(RESOURCES.map((r) => [r, { about: SPEC[r].about, actions: Object.fromEntries(Object.entries(SPEC[r].actions).map(([a, v]) => [a, v![1]])) }])) as Record<Resource, { about: string; actions: Partial<Record<Action, string>> }>
export const ALL_PERMS: Perm[] = RESOURCES.flatMap((r) => (ACTIONS.filter((a) => SPEC[r].actions[a])).map((a) => `${r}:${a}` as Perm))

// How Roles & Permissions groups the areas. Every resource must sit in exactly one group (pnpm test:unit checks it),
// or it could not be ticked.
export const PERM_GROUPS: { title: string; hint: string; areas: Resource[] }[] = [
  { title: 'Leads & admissions', hint: 'From the first call to an admitted student', areas: ['call', 'enquiry', 'lead', 'weblead', 'b2b', 'registration', 'document', 'reglink', 'transfer', 'share'] },
  { title: 'Fees & expenses', hint: 'Money coming in and going out', areas: ['fee', 'receipt', 'expense'] },
  { title: 'Academics', hint: 'Classes, teaching, grades and certificates', areas: ['batch', 'attendance', 'classrating', 'masterclass', 'assessment', 'teaching', 'certificate', 'printing', 'internship', 'lettertemplate'] },
  { title: 'Students & messages', hint: 'Help desk, notices, e-mail wording, the branch mailbox and bulk WhatsApp', areas: ['helpdesk', 'announcement', 'template', 'branchmail', 'broadcast'] },
  { title: 'Events & colleges', hint: 'Seminars, workshops and webinars; the colleges’ portal and the leads that come from them', areas: ['event', 'certdesign', 'campus', 'collegelead'] },
  { title: 'Administration', hint: 'People, branches and how the panel is set up', areas: ['branch', 'user', 'role', 'catalog', 'setting', 'recycle'] },
  { title: 'HR & team', hint: 'Employees, staff attendance, leaves, payroll, tasks and weekly reports', areas: ['staff', 'payroll', 'task', 'weeklyreport', 'kiosk'] },
  { title: 'Oversight', hint: 'Numbers, escalations and history', areas: ['report', 'overdue', 'audit'] },
]

/** Ticks whose page works on another area's records: they bring that area's "See" too (Lead Distribution hands out
 *  leads and random calls, so "Hand out leads" cannot work without seeing them). */
const NEEDS: Partial<Record<string, string[]>> = {
  'lead:assign': ['enquiry:read', 'call:read'],
}

/**
 * Ticks that only the head office login (Super Admin) can use, whatever role holds them: they change what every branch
 * shares (branches, roles, sign-in security, connections, expense categories, approving course categories, correcting a
 * printed certificate). Roles & Permissions marks them, so a tick given to another role is not expected to work.
 */
export const HEAD_LOGIN_ONLY: ReadonlySet<string> = new Set([
  'branch:create', 'branch:update', 'branch:activate', 'branch:staff', 'branch:numbering', 'branch:delete', 'role:update',
  'setting:security', 'setting:integrations', 'expense:categories', 'catalog:approve', 'certificate:update',
])

/** Rule: nobody can act on an area they cannot see. Any tick in an area brings that area's "See" with it (where it has
 *  one), and a tick that works on another area brings that one's (NEEDS). */
export function withRequired(perms: readonly string[]): string[] {
  return [...new Set(perms.flatMap((perm) => {
    const res = perm.split(':')[0] as Resource
    return [...(SPEC[res]?.actions.read ? [`${res}:read`] : []), ...(NEEDS[perm] ?? []), perm]
  }))]
}

/** super = every permission, all branches. student = the student portal only. staff = what the role lists, in their branch. */
export type RoleKind = 'super' | 'staff' | 'student' | 'partner'
export type RoleDef = { key: string; name: string; description: string; kind: RoleKind; locked: boolean; perms: Perm[]; /** works for the whole institute: needs no branch (roles.no_branch) */ noBranch?: boolean }

const p = (r: Resource, ...a: Action[]) => a.map((x) => `${r}:${x}` as Perm)
/** Shared by every branch (the branch list, roles, courses, global rules and connections), so only head office holds these. */
const HEAD_OFFICE: Perm[] = [...p('branch', 'read', 'create', 'update', 'activate', 'staff', 'numbering', 'delete'), ...p('role', 'read', 'update'), ...p('catalog', 'update', 'approve', 'delete'),
  ...p('setting', 'update', 'security', 'integrations', 'channels', 'letters', 'maintenance'), ...p('weblead', 'assign', 'import'), ...p('broadcast', 'campaigns'),
  ...p('teaching', 'approve'), ...p('attendance', 'holiday', 'standin'), ...p('certificate', 'delete', 'update'), ...p('expense', 'categories'), ...p('b2b', 'read', 'create', 'update', 'assign', 'payout', 'commission', 'import', 'export'), ...p('recycle', 'read', 'update', 'delete'),
  ...p('campus', 'read', 'staff', 'approve', 'assign', 'complete', 'update', 'create', 'plan', 'export', 'delete'), ...p('collegelead', 'assign', 'import'), ...p('lettertemplate', 'read', 'create', 'update', 'delete')]
/** A branch manager runs the branch but does not teach (is not listed as a trainer). */
const NOT_MANAGER: Perm[] = [...HEAD_OFFICE, ...p('teaching', 'read'), ...p('staff', 'times'), ...p('kiosk', 'create'), ...p('payroll', 'cancel')]
export const DEFAULT_ROLES: RoleDef[] = [
  { key: 'super_admin', name: 'Super Admin', kind: 'super', locked: true, description: 'Head office. Everything, in every branch.', perms: ALL_PERMS },
  { key: 'branch_manager', name: 'Branch Manager', kind: 'staff', locked: false, description: 'Branch head: everything a super admin can do, inside their own branch.', perms: ALL_PERMS.filter((x) => !NOT_MANAGER.includes(x)) },
  { key: 'academic_manager', name: 'Academic Manager', kind: 'staff', locked: false, description: 'Runs the teaching side: courses, batches and their trainers, attendance, tests and capstones, syllabus and notes; requests certificates and internship letters; notices and students’ questions.', perms: [
    ...p('catalog', 'read', 'create', 'update', 'export', 'import'), ...p('registration', 'read', 'export', 'complete'), ...p('document', 'read'), ...p('transfer', 'read', 'assign', 'export'), ...p('share', 'read', 'create', 'approve', 'assign', 'delete'),
    ...p('batch', 'read', 'all', 'create', 'update', 'members', 'trainer', 'delete', 'import', 'details'), ...p('attendance', 'read', 'create', 'update', 'import'), ...p('classrating', 'details'), ...p('masterclass', 'read', 'create', 'update', 'delete', 'whatsapp'),
    ...p('assessment', 'read', 'create', 'approve', 'delete'), ...p('teaching', 'read', 'create', 'delete'), ...p('certificate', 'read', 'create', 'export'), ...p('printing', 'read'), ...p('internship', 'read', 'create', 'update'), ...p('report', 'read', 'export'),
    ...p('event', 'read', 'create', 'update', 'delete', 'export'), ...p('certdesign', 'read', 'update'), ...p('announcement', 'read', 'create', 'delete'), ...p('helpdesk', 'read', 'update')] },
  { key: 'counselor', name: 'Counselor', kind: 'staff', locked: false, description: 'Enquiries and admissions: works their leads (handed-out, website and college ones), registers students, collects fee payments and asks accounts for fee changes; requests transfers, classes and internship letters; requests and issues certificates once accounts has cleared the fees.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'create', 'update', 'followup', 'export'), ...p('enquiry', 'read', 'create', 'update', 'fee', 'followup', 'status', 'export'), ...p('lead', 'read'),
    ...p('weblead', 'read', 'update'), ...p('collegelead', 'read', 'update'),
    ...p('registration', 'read', 'pii', 'money', 'create', 'update', 'details', 'status', 'backdate', 'export'), ...p('document', 'read', 'idproof', 'create', 'delete'), ...p('reglink', 'read', 'create'),
    ...p('transfer', 'read', 'create', 'approve', 'delete', 'export'), ...p('share', 'read', 'create', 'approve', 'delete'),
    ...p('fee', 'read', 'create', 'backdate', 'discount', 'request', 'export'), ...p('receipt', 'read', 'print'),
    ...p('batch', 'read'), ...p('attendance', 'read'), ...p('certificate', 'read', 'create', 'approve', 'reject', 'export'), ...p('internship', 'read', 'create', 'update'), ...p('event', 'read'), ...p('report', 'read'), ...p('announcement', 'read')] },
  { key: 'telecaller', name: 'Telecaller', kind: 'staff', locked: false, description: 'Calls the leads assigned to them (from any branch), records the outcome and the next follow-up, and sends a registration link to those who join.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'create', 'update', 'followup', 'export'), ...p('enquiry', 'read', 'create', 'update', 'fee', 'followup', 'status', 'export'), ...p('lead', 'read', 'take'),
    ...p('weblead', 'read'), ...p('collegelead', 'read'), ...p('reglink', 'read', 'create'), ...p('enquiry', 'reqreg'), ...p('announcement', 'read')] },
  { key: 'rm_team', name: 'RM Team', kind: 'staff', locked: false, description: 'Telecaller head: gets the calls and leads counselors did not close in time (Transferred Leads), gives them to telecallers, answers requests to get one back, and follows the team (Team Progress, Lead Distribution). No money.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'update', 'followup'), ...p('enquiry', 'read', 'update', 'followup', 'status', 'reqreg'), ...p('lead', 'read', 'assign', 'take'), ...p('announcement', 'read')] },
  { key: 'accountant', name: 'Accountant', kind: 'staff', locked: false, description: 'Accounts: checks the fees admissions collects (remarks to fix), approves fee changes and discounts, reverses wrong entries and records refunds; clears fees and issues certificates; keeps expenses and budgets.', perms: [
    ...p('catalog', 'read'), ...p('enquiry', 'read', 'export'), ...p('registration', 'read', 'money', 'export'), ...p('document', 'read'), ...p('transfer', 'read', 'export'), ...p('share', 'read'),
    ...p('fee', 'read', 'discount', 'plan', 'update', 'clear', 'approve', 'refund', 'export', 'import'), ...p('announcement', 'read'), ...p('receipt', 'read', 'print'),
    ...p('certificate', 'read', 'clear', 'approve', 'reject', 'export'), ...p('printing', 'read'), ...p('report', 'read', 'money', 'export'), ...p('expense', 'read', 'create', 'update', 'delete', 'export', 'import', 'budget'),
    ...p('payroll', 'read', 'approve', 'export')] },
  { key: 'hr', name: 'HR', kind: 'staff', locked: false, description: 'People: employees and their logins, cards, shifts, staff attendance, leaves, the task chart and weekly reports; and the interns, whose selection letters and completion certificates they issue.', perms: [
    ...p('catalog', 'read'), ...p('user', 'read', 'update', 'export'), ...p('registration', 'read', 'export'), ...p('document', 'read'), ...p('transfer', 'read', 'export'), ...p('share', 'read'),
    ...p('internship', 'read', 'create', 'update', 'approve', 'cancel', 'delete'), ...p('announcement', 'read'),
    ...p('staff', 'read', 'pii', 'create', 'roles', 'update', 'assign', 'approve', 'correct', 'present', 'leave', 'plan', 'export', 'delete', 'members'), ...p('task', 'read', 'plan'), ...p('weeklyreport', 'read', 'approve'),
    ...p('payroll', 'read', 'update', 'create', 'export')] },
  { key: 'employee', name: 'Employee', kind: 'staff', locked: false, description: 'An employee with no other panel work: their own attendance, leaves, tasks and weekly report (My HR, Tasks).', perms: [...p('catalog', 'read'), ...p('announcement', 'read')] },
  { key: 'attendance_kiosk', name: 'Attendance Kiosk', kind: 'staff', locked: false, description: 'The login of the shared attendance screen (/attendance) of a branch: employees mark in / out there with their code or card and a picture.', perms: [...p('catalog', 'read'), ...p('kiosk', 'create')] },
  { key: 'printing', name: 'Printing', kind: 'staff', locked: false, description: 'Prints the certificates: each one issued shows up in their queue; downloading it marks it printed.', perms: [
    ...p('printing', 'read', 'update', 'complete')] },
  { key: 'trainer', name: 'Trainer', kind: 'staff', locked: false, description: 'Their own batches: classes and syllabus, notes, attendance, tests and marks, capstone sign-off and students’ project help.', perms: [
    ...p('catalog', 'read'), ...p('registration', 'read', 'export'), ...p('document', 'read'), ...p('transfer', 'read', 'export'), ...p('share', 'read'), ...p('batch', 'read'), ...p('attendance', 'read', 'create'),
    ...p('assessment', 'read', 'create', 'approve', 'delete'), ...p('teaching', 'read', 'create'), ...p('certificate', 'read', 'export'), ...p('internship', 'read'), ...p('event', 'read'), ...p('announcement', 'read'), ...p('masterclass', 'read')] },
  { key: 'support', name: 'Support Team', kind: 'staff', locked: false, description: 'Answers questions: sees students, fees, receipts and certificates (read-only) and answers help-desk tickets.', perms: [
    ...p('catalog', 'read'), ...p('enquiry', 'read', 'export'), ...p('registration', 'read', 'money', 'export'), ...p('document', 'read'), ...p('transfer', 'read', 'export'), ...p('share', 'read'), ...p('fee', 'read', 'export'), ...p('receipt', 'read', 'print'),
    ...p('batch', 'read'), ...p('attendance', 'read'), ...p('certificate', 'read', 'export'), ...p('internship', 'read'), ...p('helpdesk', 'read', 'update'), ...p('announcement', 'read')] },
  { key: 'helpdesk', name: 'Student Help Desk', kind: 'staff', locked: false, description: 'Helps enrolled students: answers and assigns their tickets; their fees, receipts, attendance, certificate and internship requests; posts notices.', perms: [
    ...p('catalog', 'read'), ...p('registration', 'read', 'money', 'export'), ...p('document', 'read'), ...p('transfer', 'read', 'export'), ...p('share', 'read'), ...p('fee', 'read', 'export'), ...p('receipt', 'read', 'print'), ...p('batch', 'read'), ...p('attendance', 'read'),
    ...p('certificate', 'read', 'create', 'export'), ...p('internship', 'read', 'create', 'update'), ...p('helpdesk', 'read', 'update', 'assign', 'export'), ...p('announcement', 'read', 'create')] },
  { key: 'front_desk', name: 'Front Desk', kind: 'staff', locked: false, description: 'Walk-ins: logs calls and enquiries, and gives a registration link to those who join.', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'create', 'update', 'followup', 'export'), ...p('enquiry', 'read', 'create', 'update', 'fee', 'followup', 'status', 'export'), ...p('reglink', 'read', 'create'), ...p('event', 'read'), ...p('announcement', 'read')] },
  { key: 'virtual_academic_manager', name: 'Online Academic Manager', kind: 'staff', locked: false, noBranch: true, description: 'Runs the teaching side for online students across all branches: courses, batches and their trainers, attendance, tests, syllabus and notes; requests certificates and internship letters; can access trainers at any centre and take classes when a batch is running.', perms: [
    ...p('catalog', 'read', 'create', 'update', 'export', 'import'), ...p('registration', 'read', 'export', 'complete', 'modeonline'), ...p('document', 'read'), ...p('transfer', 'read', 'assign', 'export'), ...p('share', 'read', 'create', 'approve', 'assign', 'delete'),
    ...p('batch', 'read', 'all', 'online', 'create', 'update', 'members', 'trainer', 'delete', 'import', 'details'), ...p('attendance', 'read', 'create', 'update', 'import'), ...p('classrating', 'details'), ...p('masterclass', 'read'),
    ...p('assessment', 'read', 'create', 'approve', 'delete'), ...p('teaching', 'read', 'create', 'delete'), ...p('certificate', 'read', 'create', 'export'), ...p('printing', 'read'), ...p('internship', 'read', 'create', 'update'), ...p('report', 'read', 'export'),
    ...p('event', 'read', 'create', 'update', 'delete', 'export'), ...p('certdesign', 'read', 'update'), ...p('announcement', 'read', 'create', 'delete'), ...p('helpdesk', 'read', 'update')] },
  { key: 'campus_coordinator', name: 'Campus Coordinator', kind: 'staff', locked: false, noBranch: true, description: 'Works with colleges (Campus Connect): verifies college sign-ups, answers their bookings and messages, assigns the team, runs the seminars and adds the college leads they bring.', perms: [
    ...p('catalog', 'read'), ...p('campus', 'read', 'staff', 'approve', 'assign', 'complete', 'update', 'create', 'plan', 'export'),
    ...p('collegelead', 'read', 'create', 'update', 'export'), ...p('event', 'read', 'create', 'update', 'export'), ...p('certdesign', 'read', 'update'), ...p('announcement', 'read')] },
  { key: 'marketing', name: 'Marketing', kind: 'staff', locked: false, description: 'Brings leads in and hands them out: website and college leads, lead distribution to telecallers and counselors, bulk WhatsApp, seminars and the lead reports (no money).', perms: [
    ...p('catalog', 'read'), ...p('call', 'read', 'export', 'import'), ...p('enquiry', 'read', 'create', 'update', 'followup', 'status', 'export', 'import'), ...p('lead', 'read', 'assign'),
    ...p('weblead', 'read', 'update', 'export', 'delete'), ...p('collegelead', 'read', 'create', 'update', 'export'), ...p('broadcast', 'read', 'create'),
    ...p('event', 'read', 'create', 'update', 'export'), ...p('certdesign', 'read', 'update'), ...p('report', 'read', 'export'), ...p('announcement', 'read')] },
  { key: 'b2b_manager', name: 'B2B Manager', kind: 'staff', locked: false, description: 'Runs B2B for every branch, instead of head office: onboards business partners and gives them their login, edits them and their commission %, works the B2B inbox (sends each partner lead to a branch or turns it down), bulk-uploads partner leads, records payouts with proof, sets the default commission % and downloads the B2B sheets.', perms: [
    ...p('catalog', 'read'), ...p('announcement', 'read'), ...p('b2b', 'read', 'create', 'update', 'assign', 'payout', 'commission', 'import', 'export')] },
  { key: 'b2b_partner', name: 'B2B Partner', kind: 'partner', locked: true, description: 'A business partner: sends leads and sees their own leads, students, fees and income in the partner portal.', perms: [] },
  { key: 'campus_contact', name: 'Campus Contact', kind: 'partner', locked: true, description: 'A college’s TPO, staff member or other contact: books activities and sees their own college in the Campus Connect portal.', perms: [] },
  { key: 'student', name: 'Student', kind: 'student', locked: true, description: 'Student portal: own fees, receipts, classes and certificate.', perms: [
    ...p('fee', 'read'), ...p('receipt', 'read', 'print'), ...p('attendance', 'read'), ...p('certificate', 'read', 'create')] },
]
export const DEFAULT_ROLE = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.key, r])) as Record<string, RoleDef>

/** Who is asking: an actor with live permissions (loaded from the roles table), or bare role key(s) -> default roles. */
export type Subject = string | readonly string[] | { role: string; roles?: readonly string[]; perms?: readonly string[]; ownOnly?: boolean }

/** Areas that run a branch (its staff, roles, settings). Someone working in a branch for their own work only just sees them. */
const BRANCH_ADMIN: readonly string[] = ['user', 'role', 'branch', 'setting', 'branchmail', 'template', 'lettertemplate', 'helpdesk', 'recycle']

// A page asks can() a hundred times and more about the same person: their permission list becomes a Set once, not at
// every question. Kept per list (each request loads its own) and gone with it; read only.
const SETS = new WeakMap<readonly string[], { n: number; set: Set<string> }>()
function setOf(perms: readonly string[]): Set<string> {
  const kept = SETS.get(perms)
  if (kept && kept.n === perms.length) return kept.set
  const set = new Set(perms)
  SETS.set(perms, { n: perms.length, set })
  return set
}

function permSet(s: Subject): Set<string> {
  if (typeof s === 'object' && !Array.isArray(s) && 'role' in s) {
    if (s.perms && !s.ownOnly) return setOf(s.perms)
    const all = s.perms ? new Set(s.perms) : permSet(s.roles ?? [s.role])
    if (s.ownOnly) for (const perm of all) if (BRANCH_ADMIN.includes(perm.split(':')[0]) && !perm.endsWith(':read')) all.delete(perm)
    return all
  }
  const keys = typeof s === 'string' ? [s] : (s as readonly string[])
  return new Set(keys.flatMap((k) => DEFAULT_ROLE[k]?.perms ?? []))
}

export function can(who: Subject, action: Action, resource: Resource): boolean {
  return permSet(who).has(`${resource}:${action}`)
}

export function assertCan(who: Subject, action: Action, resource: Resource): void {
  if (!can(who, action, resource)) throw new Error(`Forbidden: ${action} ${resource}`)
}

/** Permissions that manage people, money approvals or the system itself (as opposed to day-to-day work). */
export const isManagementPerm = (perm: string) => {
  const [res, act] = perm.split(':')
  return ['user', 'role', 'branch', 'setting', 'branchmail', 'template', 'lettertemplate', 'helpdesk', 'recycle'].includes(res)
    || ['approve', 'assign', 'clear', 'delete', 'discount', 'refund', 'complete', 'reject', 'cancel', 'restore', 'backdate', 'idproof', 'all', 'roles', 'password', 'campaigns'].includes(act)
}

/**
 * No privilege escalation. A super admin may give any role. Anyone else (a branch head) may give a staff role only if
 * that role cannot itself create users, and every management permission in it is one they hold themselves.
 * Day-to-day permissions (e.g. marking attendance) do not count, so a branch head can still add trainers.
 */
export function mayGrant(granter: { isSuper: boolean; perms: readonly string[] }, role: { kind: string; permissions: readonly string[] }): boolean {
  if (granter.isSuper) return role.kind !== 'student' && role.kind !== 'partner'
  if (role.kind !== 'staff' || role.permissions.includes('user:create')) return false
  const own = new Set(granter.perms)
  return role.permissions.filter(isManagementPerm).every((p) => own.has(p))
}
