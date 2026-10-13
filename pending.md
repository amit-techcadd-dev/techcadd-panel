# pending.md — what is done, what is left, limits and improvements

Checked on 12 Oct 2026 (commit `a8d2548`) against the three plans: `insti.md` (operating plan), `project.md`
(ERP blueprint), `fildes.md` (fields of the old forms), plus an engineering review. Read-only check: code,
migrations and docs; nothing was run against the database. Typecheck passes; the unit test (permissions) passes 11/11.

Legend: ✅ done · 🟡 partly done · ❌ not done · 🔁 built differently from the plan (on purpose)

---

## 1. Summary

**Solid and complete:** multi-branch with database-level isolation (RLS on all 54 tables), roles as data,
Random call → Enquiry → Registration, lead distribution, fees with an append-only ledger and gapless receipts
(PDF + QR verification), fee plans, certificates with the 3-way lock (fees · attendance · capstone) and public
verification, student portal, teaching flow (syllabus, trainer panel, tests, notes, calendar, project help),
help desk, announcements, web leads, API + webhooks, 2-step sign-in, recycle bin, reconciliation job, CI.

**Biggest things still missing:** online payment gateway, inter-branch student transfer, demo-class
scheduling, walk-in tokens, campaigns/coupons, events, leaderboards, birthday wishes, biometric attendance.

**Must fix before relying on it in production (top 5):**
1. Sign-in attempt limit is switched off (`modules/auth/login.ts:19`): passwords can be guessed without limit.
2. A short database error can make every branch read-only ("set up branch e-mail") — `lib/config/store.ts:75,110`.
3. Dates around midnight: "today" is computed in UTC in several places; between 00:00–05:30 IST reminders,
   "overdue" and new-year receipt/registration numbers can be a day / a period off.
4. No way to correct a wrong payment (no reversal / refund), and the 25 % discount rule can be bypassed.
5. Drizzle schema is out of date (12 tables only in SQL): never run `drizzle-kit push/generate`.

---

## 2. By area

### Leads & admissions
- ✅ Random call, follow-ups, promote to enquiry; enquiry statuses with history; lead categories; lead distribution; web leads (website form webhook); lead cycle timeline.
- ✅ Registration (REG-year-branch-0001), upgrade, status update (active / hold / discontinued) with reason; Aadhaar check; photo with face check; documents.
- 🔁 Stages are new / contacted / follow-up / demo / joined / not-joined / dead (plan said Hot/Warm/Cold/Dormant).
- 🟡 Counselor sees the whole branch's enquiries (plan: only own); only telecallers are limited to assigned leads.
- ❌ Follow-up SLA / auto-escalation to branch manager and super admin make new sidelink for this  — the `followup.sla_hours` setting exists but nothing uses it.
- ✅ Inter-branch: a mobile / e-mail / date of birth + name typed on a call, lead, enquiry or admission shows the same person in other branches (and this one) with their call / lead / admission, and copies their details in; the student profile shows the other branches. Transfers: the branch a student leaves asks (Registrations → transfer icon), the other accepts in Admissions → Transfers; the student, course, balance, installments, documents and login move; the old registration stays TRANSFERRED with its payments.
- ✅ Course completed: on its own once a batch of the student has covered the whole syllabus, the course certificate (with the project certificate when chosen) is issued, and the internship letters picked at admission are issued; a manager can also mark it by hand with a reason (Registrations → Update status).
- Old-form fields (`fildes.md`) not in the UI:
  - Enquiry: **Demo by**, **Final remarks** (columns exist, no input); visited date not editable; no date for "will take time to register".
  - Registration: Semester, Job role, Company, Skills, Country (in DB, not on the form); "Workplace" saved as college.
  - Random call: entering a qualification always records the person as "Student".

### Fees
- ✅ Payment + ledger + receipt in one step; gapless receipt numbers per branch per financial year; PDF with QR; public receipt check.
- ✅ Fee plans (monthly / alternate / custom), fee-change approval, payment proof upload, reminders (WhatsApp / SMS / e-mail — queued until a provider is set up).
- ✅ Counselors take fee payments and send fee-change requests (total, plan, discount); accountants or the branch head approve them. Accountants don't take payments: they check them and raise **remarks** (whole fees or one receipt) that the counselor fixes and marks fixed with a note. Ticks: Fees → "Take payments", "Change fees / discounts, approve fee requests", "Check fees / raise remarks".
- ✅ Payment reversal (wrong entry / refund) by the branch head; receipt kept as CANCELLED.
- 🟡 Discount rule (>25 % needs manager) applies only to `applyDiscount`; the offer at registration and "change total fee" skip it, and the offer is not a DISCOUNT ledger row.
- 🔁 GST is captured (0/5/12/18 %), although the plan decided "no GST". Decide; if kept, a proper GST invoice is needed.
- ❌ Reverse / refund a wrong payment.
- ❌ Online payment (Razorpay / Cashfree) and student self-pay in the portal.
- ❌ Trainer payouts, payroll.

### Teaching & students
- ✅ Syllabus per course (set when a course is added), trainer My Classes: today's class + attendance + topics, tests with marks and answer-sheet photo, notes (link / text / file) to students and/or all trainers, calendar (classes held, coming up, tests).
- ✅ Batch trainer can be changed; students added / removed; counselor adds only students they admitted.
- ✅ Student portal: course, trainer name + e-mail, fees, receipts, attendance calendar, syllabus with today's topic, notes, grades, ID card, certificate, help desk, **Ask a trainer** (all trainers of all branches see it; student picks one).
- ✅ Office: Students list icons — attendance calendar pop-up, project help (requests + trainer who helped), full profile.
- 🟡 "Only their own batches" for trainers is enforced in the app, not in the database (RLS is branch-wide).
- 🟡 Syllabus is shared by all branches: any branch's academic manager can change it for everyone.
- ✅ Trainers are e-mailed when a student asks for help (branch trainers + academic managers + the student's batch trainer; every branch's trainers when the branch has none) and when the student chooses them. Needs e-mail set up in Settings.
- ❌ Biometric attendance, Zoom / Meet classes.

### Certificates & documents
- ✅ Request → accounts clear fees → issue; eligibility re-checked at issue; HMAC hash; /verify page; revoke; signatures; internship letters with templates.
- 🟡 Student is not told when the certificate is issued (no e-mail / WhatsApp; only the portal and a webhook).
- ❌ Certificate template builder (design is fixed in code).
- 🟡 PDFs print "Rs." and "?" for ₹ and non-English names (standard PDF fonts).

### Help desk & communication
- ✅ Student tickets with replies, categories, branch staff + super admin; shown first on the dashboard and in the bell.
- 🟡 Branch staff see a ticket at the same time as super admin (no "super admin first, then forward").
- ✅ Tickets: staff raise internal tickets (My Tickets) to their branch manager or head office; every ticket has a priority with its SLA timer (urgent 4 h, high 12 h, normal 24 h, low 72 h), an assignee, escalation (overdue -> branch manager, +24 h -> head office, or by hand) and a 1-5 star rating from whoever raised it.
- ✅ Branded e-mails (logo + "system-generated, do not reply"); per-branch mail server.

### Reports
- ✅ Branch / all-branch dashboards, dues aging, funnel, sources, graphs, per-staff calls / visits / registrations, collections, logs.
- ✅ Leaderboards (Reports → Leaderboards): telecaller / counselor conversion %, trainer index (attendance, tests, syllabus, help), student ranking (attendance + tests, by batch), over any period.
- ❌ Campaign ROI / UTM tracking.
- ✅ Birthday wishes: a festive e-mail to each active student on their birthday (daily job, once a year per e-mail; 29 Feb → 28 Feb) and a balloons-and-confetti celebration when they open the portal that day.
- ✅ Message templates (Management → Message templates, head office + branch managers): birthday e-mail and card, help desk reply e-mail, trainer help e-mails, ready-made announcements; head office default, branch's own wins. Staff see today's student birthdays bottom-right with a WhatsApp wish.
- ✅ Syllabus shared by every branch with head office approval: an academic manager / branch manager sends a change (topics and file), head office sees what changes and approves (live for all branches, batches' ticks kept) or turns it down; the author can withdraw. Students of every branch see their course's syllabus.
- ❌ Campaigns & coupons, events & workshops, anniversary wishes.
