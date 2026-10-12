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
- ❌ Meta / Google Ads lead webhooks · call recordings · call disposition tags (lookup exists, unused).
- ❌ Follow-up SLA / auto-escalation to branch manager — the `followup.sla_hours` setting exists but nothing uses it.
- ❌ Inter-branch student transfer (also blocked by people being stored per branch).
- ❌ "Mark course completed" — no status change leads to *completed* (only the importer sets it).
- ❌ Walk-in tokens / counters · career questionnaire · demo-class scheduling, reminders and feedback.
- Old-form fields (`fildes.md`) not in the UI:
  - Enquiry: **Demo by**, **Final remarks** (columns exist, no input); visited date not editable; no date for "will take time to register".
  - Registration: Semester, Job role, Company, Skills, Country (in DB, not on the form); "Workplace" saved as college.
  - Random call: entering a qualification always records the person as "Student".

### Fees
- ✅ Payment + ledger + receipt in one step; gapless receipt numbers per branch per financial year; PDF with QR; public receipt check.
- ✅ Fee plans (monthly / alternate / custom), fee-change approval, payment proof upload, reminders (WhatsApp / SMS / e-mail — queued until a provider is set up).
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
- ❌ Notifications to trainers when a student asks for help (only a dashboard tile / bell count).
- ❌ Biometric attendance, Zoom / Meet classes.

### Certificates & documents
- ✅ Request → accounts clear fees → issue; eligibility re-checked at issue; HMAC hash; /verify page; revoke; signatures; internship letters with templates.
- 🟡 Student is not told when the certificate is issued (no e-mail / WhatsApp; only the portal and a webhook).
- ❌ Certificate template builder (design is fixed in code).
- 🟡 PDFs print "Rs." and "?" for ₹ and non-English names (standard PDF fonts).

### Help desk & communication
- ✅ Student tickets with replies, categories, branch staff + super admin; shown first on the dashboard and in the bell.
- 🟡 Branch staff see a ticket at the same time as super admin (no "super admin first, then forward").
- ❌ Staff can't raise internal tickets; no priority, assignee, SLA timer, escalation or rating.
- ✅ Branded e-mails (logo + "system-generated, do not reply"); per-branch mail server.

### Reports
- ✅ Branch / all-branch dashboards, dues aging, funnel, sources, graphs, per-staff calls / visits / registrations, collections, logs.
- ❌ Leaderboards (telecaller conversion %, trainer index, student ranking), campaign ROI / UTM tracking.
- ❌ Campaigns & coupons, events & workshops, birthday / anniversary wishes.

### Platform
- ✅ RLS on every table, roles as data, 2-step sign-in by e-mail, password policy, encrypted settings secrets, audit log, recycle bin (30 days), reconciliation job, health check, Dockerfile, CI with 22 database test suites + e2e.
- 🔁 No BullMQ (in-process scheduler with locks), no S3 (files stored in Postgres), no Auth.js (own JWT login). All work; see limits below.
- ❓ Not verifiable from code: whether the Coolify deploy is live, backups run off-server, providers (WhatsApp / SMS) send for real, real courses / branch addresses are loaded.

---

## 3. Limitations (what to know)

| # | Limitation | Effect |
|---|---|---|
| 1 | Branch can't save anything until its e-mail is set up (`BRANCH_EMAIL_OPTIONAL=1` turns this off) | A new branch is read-only at first; a DB blip can show the same block everywhere |
| 2 | Files (photos, documents, notes, syllabus) are stored inside the database | Database and backups grow; fine for now, plan object storage later |
| 3 | Jobs (reminders, purge, reconcile) run inside the web app | If the app is down, jobs wait; no retry queue |
| 4 | Payments are entered by staff only | No automatic reconciliation with the bank / UPI |
| 5 | One person record per branch | Same student in two branches = two people; blocks transfer |
| 6 | Purge after 30 days hard-deletes registrations (and their ledger rows if unpaid) | Can't recover after 30 days |
| 7 | WhatsApp / SMS settings are global, only e-mail is per branch | All branches share one WhatsApp number / SMS sender |
| 8 | Same secret signs certificates and receipts; one secret for login + settings encryption | Rotating a secret invalidates QR codes / saved passwords |
| 9 | Logout is a plain link (GET) and is not in the audit log | Low risk |
| 10 | Website `script-src 'unsafe-inline'` in the security policy | XSS protection from the policy is weak |

---

## 4. Improvements (priority order)

**Fix now (security / correctness)**
1. Turn the sign-in limit back on + account lockout; read the client IP from the proxy's last hop, not the first.
2. `lib/config/store.ts`: don't treat a DB error as "not configured", don't cache it.
3. Set the DB session time zone to Asia/Kolkata and use `todayIST()` everywhere (notifications, academics, letters, calendars, numbering).
4. Payment reversal (adjustment + cancelled receipt kept) and apply the discount rule to the registration offer and fee changes; add `CHECK (amount > 0)` on money tables.
5. RLS: block students from `web_leads`, `signature_images`, `user_branches`; limit syllabus writes to the permission.
6. `run()` in `app/actions.ts`: return a plain message for database errors (don't show SQL details).
7. Remove or lock `modules/ops/reset.ts` (truncates everything, unused); don't purge registrations that have ledger history.
8. Drizzle: add the 12 SQL-only tables to the schema, or remove `db:generate` and note "SQL migrations only".

**Next (product)**
9. Fill the old-form gaps: Demo by, Final remarks, editable visited date, full occupation fields on registration.
10. "Mark course completed" (manager), certificate-issued e-mail to the student, trainer e-mail when a student asks for help.
11. Online payment (Razorpay: payment link + webhook → same receipt flow) and pay-from-portal.
12. Inter-branch transfer (needs one person across branches).
13. Use `followup.sla_hours`: overdue / hot leads alert the branch manager.
14. Demo classes (schedule, reminder, feedback) → walk-in tokens → campaigns / coupons → leaderboards → birthday wishes → events.
15. Help desk: "super admin first, then forward to branch" if wanted; priority, assignee, SLA, rating; staff tickets.

**Quality**
16. Tests for teaching, project help, help desk, announcements, trainer requests, API / webhooks, purge, 2-step sign-in, branch-email gate; RLS tests for migrations 0054–0061.
17. Indexes: `batches(trainer_id)`, `help_offers(trainer_id)`, `help_requests(person_id, chosen_trainer_id)`; calendar to use a date range.
18. Migrations: advisory lock (safe with several app copies) and a separate migration login.
19. Add ESLint; move to nonce-based CSP; Unicode font in PDFs (₹, Hindi / Punjabi names).
20. Update `insti.md` to match what was built (no BullMQ / S3 / Auth.js, accounts-clearance step, GST, purge policy).
