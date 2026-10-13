# pending.md — what is done, what is left, what to fix and what to add

Checked on 13 Oct 2026 at commit `aceeffd`. This is a deep, read-only review of the code, migrations (0000–0073) and tests, in three
parts: security & permissions, money & data correctness, and features vs the plans (`project.md`, the old `insti.md` /
`fildes.md`). Typecheck passes. The suites written this month pass against the local database: fees, transfer,
completion, birthday, templates, syllabus, tickets, registration, enquiry, reconcile, RLS. Suites that still fail from before: `test:lists` (3 checks), `test:student` (1), `test:rbac` (1 — "branch head cannot promote"). `test:certificate` and `test:pdf` were brought up to date (13 Oct).

Legend: ✅ done · 🟡 partly done · ❌ not done · 🔁 built differently from the plan (on purpose) · 🐞 bug found in review

---

## 1. Summary

**Solid:**
- Multi-branch with database-level isolation (RLS) and roles as data.
- Random call → Enquiry → Registration; lead distribution; web leads.
- Fees: append-only ledger, gapless receipts with QR verification, fee plans, payment reversal.
- Certificates with the 3-way lock and public verification; course completion.
- Inter-branch matching and transfers.
- Student portal (syllabus, notes, grades, interview prep, birthday) and trainer panel.
- Help desk with SLA, escalation and rating, plus internal tickets.
- Leaderboards, message templates, announcements, API + webhooks, 2-step sign-in with lockout, recycle bin, reconciliation job, CI.

**Biggest things still missing:**
- Online payment gateway and a GST tax invoice.
- Database backup.
- Expenses and staff attendance / payroll.
- Demo-class scheduling and walk-in tokens.
- Campaigns / coupons and events.
- Biometric attendance.

**Fix before relying on it in production (top 10, from the review — section 3 has the details):**
1. ✅ ~~Discount limit bypass~~ — the 25 % limit is removed on purpose: counselors give the discount a student needs.
2. ✅ ~~Collections count reversed payments~~ — fixed: dashboard, Reports and "collected today" count only payments that stand, by the date they were paid.
3. ✅ ~~Total fee gross vs net~~ — fixed: the total fee is always the fee after discounts (a discount lowers it, with its GST split; old rows corrected by migration 0074); the money check compares it with charges less discounts.
4. ✅ ~~Money on a transferred record~~ — fixed: payments, discounts, fee changes, plans and reversals are refused on a TRANSFERRED registration, and a fee-change request waiting there is closed on transfer.
5. ✅ ~~Certificate blocked after a transfer~~ — fixed: the old branch's classes, attendance and approved capstone are carried to the new registration, so the NEW branch issues the certificate (with its own certificate number).
6. ✅ ~~A revoked certificate can never be issued again~~ — fixed: only head office revokes (with a reason; the database checks it too); the student no longer sees it; "Issue again" requests a new one with a new number, and the old number keeps verifying as REVOKED.
7. ✅ ~~A staff member moved to another branch keeps the old branch for up to 12 h~~ — fixed: the branch is read live on every request (`lib/auth/acting.ts`), never from the sign-in session.
8. 🔒 A transfer matches the person in the new branch by mobile only: a shared family number can attach the student to someone else's record or login.
9. 🔒 Newer tables get DELETE (and UPDATE) through the database's default grant: `fee_remarks`, `registration_transfers`, `syllabus_changes`, `support_messages`.
10. ✅ ~~Drizzle schema is behind the SQL~~ — fixed: `lib/db/schema` now mirrors the database (64 tables: every column, type, default, foreign key and index), and `pnpm test:schema` (in `test:all` / CI) fails on any drift. Migrations stay hand-written SQL: `pnpm db:generate` refuses (snapshots stop at 0028; RLS, functions and triggers live only in SQL).

---

## 2. By area

### Leads & admissions
- ✅ Random call, follow-ups, promote to enquiry; enquiry statuses with history; lead categories; lead distribution; web leads; lead cycle timeline.
- ✅ Registration (REG-year-branch-0001), upgrade, status (active / hold / discontinued / completed / transferred) with reason; Aadhaar check; photo with face check; documents.
- ✅ GST rates 0 / 5 / 6 / 12 / 18 % on the registration form.
- ✅ Same person in other branches: typing a mobile, e-mail or date of birth + name on a call, lead, enquiry or admission shows them with their records, and "Use these details" copies them in. The student profile lists the other branches.
- ✅ Transfers: the old branch asks, the new branch accepts in Admissions → Transfers. The student, course, balance, installments, documents and login move. The old registration stays TRANSFERRED with its payments.
- ✅ Course completed automatically (syllabus covered + certificate + internship letters chosen at admission), or by a manager with a reason.
- 🔁 Stages are new / contacted / follow-up / demo / joined / not-joined / dead (plan: Hot/Warm/Cold/Dormant).
- 🟡 Counselors see the whole branch's enquiries (plan: only their own). Only telecallers are limited to assigned leads.
- ❌ Follow-up SLA / auto-escalation to the branch manager and head office (with its own page). The `followup.sla_hours` setting exists but nothing reads it. The ticket SLA code (`modules/support/service.ts`) can be reused.
- ❌ Demo-class scheduling (book a seat, reminder, attended, feedback) and walk-in tokens.
- ❌ Old-form fields still not in the UI:
  - Enquiry: **Demo by**, **Final remarks**, editable visited date.
  - Registration: semester / job role / company / skills / country.
  - Random call: a qualification always records the person as "Student".

### Fees
- ✅ Payment + ledger + receipt in one step; gapless receipt numbers per branch per financial year; PDF with QR; public receipt check.
- ✅ Fee plans, payment proof upload, fee-change requests, reminders (queued; they go out once a provider is set up).
- ✅ Counselors take payments and send fee-change requests; accountants or the branch head approve. Accountants check payments and raise **remarks**, which the counselor fixes.
- ✅ Payment reversal (wrong entry / refund) by the branch head; the receipt is kept as CANCELLED.
- ✅ **No fixed discount limit** (decided 13 Oct 2026): counselors (and accounts, the branch head) give the discount a student needs, with a reason — at registration (offer fee) or later (Discount tab). It is in the fee history and the activity log, and accounts can raise a remark on it. The 25 % rule and its Settings entry are gone.
- 🟡 The registration offer is not a DISCOUNT ledger row (the discount shows only as list fee − total fee).
- 🟡 GST is captured, but the receipt shows only the GSTIN: no CGST / SGST split, no SAC code, no separate tax-invoice series.
- 🟡 WhatsApp / SMS providers exist in code but are not set up, so those messages stay queued.
- ❌ Online payment (Razorpay / Cashfree / UPI) and student self-pay in the portal.
- ❌ Trainer payouts, payroll, expenses / petty cash (no branch profit & loss possible).

### Teaching & students
- ✅ Syllabus per course, **shared by every branch with head office approval** (a change waits, head office sees the difference and approves or turns it down, ticks are kept).
- ✅ **Shared students**: a student's own branch asks (Registrations → share icon) another branch to take them for some classes (classroom or online, days/times); that branch accepts into one of its batches in Admissions → Shared Students. The host sees only that student (no fees, not in its registrations); attendance and marks there count for the certificate at home; either side ends it (`test:share`).
- ✅ Trainer My Classes: today's class + attendance + topics; tests with marks and answer-sheet photo; notes; calendar.
- ✅ Student portal:
  - course and trainer, fees and receipts, attendance calendar;
  - syllabus with today's topic, notes, grades;
  - ID card, certificate;
  - help desk with rating, Ask a trainer;
  - **Interview prep** (InterviewPrep tools + course checklist);
  - **birthday celebration**.
- ✅ Trainers are e-mailed when a student asks for help, and when the student chooses them.
- 🟡 "Only their own batches" for trainers is enforced in the app, not in the database.
- ❌ Biometric attendance; Zoom / Meet classes.

### Certificates & documents
- ✅ Request → accounts clear fees → issue; eligibility re-checked at issue; HMAC hash; /verify page; revoke; signatures; internship letters with templates.
- ✅ **Course name and tools on the certificate**: the request asks "as the course" (the course's name and its skills as **Tools**; a customized course's own title and its **Modules**) or an own name and up to 12 tools; the issuer sees what will print; the words are frozen on the certificate at issue (later course changes never alter it).
- ✅ The student is **e-mailed when the certificate is issued** (view / download / project certificate / verify links; editable template). ❌ No WhatsApp yet.
- ✅ Revoke (head office only, with a reason) and issue again with a new number; the student sees only the live certificate.
- ❌ Certificate template builder (the design is fixed in code).
- ✅ PDFs (receipts, certificates, list exports) print ₹ and Punjabi / Hindi names as written: Noto Sans / Serif with Noto Sans Gurmukhi and Devanagari, shaped and embedded (`lib/pdf-fonts.ts`, `test:pdf`).

### Help desk & communication
- ✅ Student tickets and **internal tickets** (My Tickets, to the branch manager or head office), with:
  - a priority with its SLA timer (4 / 12 / 24 / 72 h);
  - an assignee;
  - escalation: overdue → branch manager, +24 h → head office, or by hand;
  - a 1–5 star rating.
- ✅ Help Desk only for head office and branch managers; everyone else uses My Tickets.
- ✅ Message templates (birthday e-mail and card, certificate e-mail, help desk reply, trainer e-mails, ready-made announcements): head office default, and a branch's own version wins in that branch.
- ✅ Birthday e-mail every morning and a staff pop-up with a WhatsApp wish.
- ✅ Branded e-mails; per-branch mail server.
- 🟡 The bell shows live counts only: there is no stored notification inbox ("read / unread").
- ❌ Campaigns & coupons, events & workshops, anniversary wishes.

### Reports
- ✅ Dashboards, dues aging, funnel, sources, graphs, per-staff work, collections, logs.
- ✅ Leaderboards: telecaller / counselor conversion %, trainer index, student ranking.
- 🐞 Collections count reversed payments; transferred students are counted twice in registration counts and graphs; the dues figures differ between Reports and the Fees page (section 3).
- ❌ Campaign ROI / UTM tracking.
- ✅ **Export to Excel (.xlsx), CSV and PDF** on every list — enquiries, leads, my leads, all enquiries, random calls, registrations, fees, students, activity log, courses, users & staff, transfers, help desk tickets and the three leaderboards — with the screen's search, filters, dates and sort, all pages (up to 10,000 rows); every download is in the activity log. 🟡 PDFs print "Rs." and "?" for Indian scripts (standard fonts).

### Platform
- ✅ CI runs the typecheck and every test suite.
- ✅ **Own work only in a second branch**: staff shared with another branch see there only their own leads, calls, students, batches and tickets; head office switches a person to full access per branch (Branches → team, or Users → Branches). Existing shares were kept at full access.
- ❌ No database backup job (no `pg_dump` anywhere) — set up a daily backup before going live.
- ❌ No lint step in CI.
- 🟡 Long lists are cut off without pages:
  - transfers 300, help desk 300, internships 300, notes 300, project help 200,
  - lead pools 500, announcements 100, recycle bin 1000.
- 🟡 Phone use: big tables (fees, registrations, enquiries) need a card layout at phone width.
- ❌ No bulk actions (assign many leads, remind many students, move a batch).

---

## 3. Review findings — what to CHANGE (bugs)

### Money & data (🐞) — all confirmed by reading the code
1. ✅ ~~Discount limit bypass~~ — no longer applies: the discount limit was removed on purpose (13 Oct 2026).
2. ✅ ~~**Collections count reversed payments**~~ — fixed (v_live_payments by paid date) in `modules/reports/service.ts` and `modules/home/service.ts`.
   - They sum ledger `payment` rows, never subtract the `refund`, and bucket by entry date.
   - Fix: sum `v_live_payments.amount` by `paid_at` (IST).
3. ✅ ~~**`total_fee` is gross in one place and net in another.**~~ — fixed: always after discounts (migration 0074 corrects old rows).
   - `applyDiscount` leaves it gross; `changeTotalFee` treats it as net; a transfer copies the gross `charged`. Reconcile check 4 alarms on every fee cut.
   - Fix: make it net everywhere (applyDiscount lowers it too) and compare the check with charge + discount.
4. ✅ ~~**Reversing a payment after a transfer**~~ — fixed (`assertOpenFees`).
   - The amount goes back on the closed old registration while the new branch still credits it.
   - Fix: block reversal when the registration is `transferred`, or post the matching charge on the new one.
5. ✅ ~~**A fee-change request waiting at the old branch survives the transfer.**~~ — fixed (closed on accept; refused on a transferred record).
   - Fix: cancel pending requests on accept; reject `transferred` in `changeTotalFee`.
6. **Transferred students counted twice**:
   - in `modules/reports/graphs.ts`, `calendar.ts` and `service.ts` (the new registration keeps the enrolment date);
   - in `collection.ts:48` (distinct person per branch).
   - Fix: leave out registrations that came in through an accepted transfer; count people by mobile.
7. ✅ ~~**A discount leaves old installments in place**~~ — fixed (installments shrink with the balance).
   - The balance is 0, but the installments stay overdue for ever.
   - Fix: call `settleInstallments` after a discount.
8. **A wrong entry cannot be entered again with the same UPI / cheque reference** — `modules/fees/service.ts:90-93`.
   - Reversed payments are counted as duplicates.
   - Fix: leave reversed payments out of the duplicate check.
9. ✅ ~~**Certificate blocked after a transfer.**~~ — fixed (prior_sessions / prior_present / prior_capstone_ok carried over; views add them).
   - Attendance and the capstone stay on the old registration (`v_certificate_eligibility`).
   - Fix: let eligibility follow `previous_registration_id`, or copy the capstone over.
10. ✅ ~~**A revoked certificate cannot be reissued**~~ — fixed in migration 0078 (one live certificate per registration).
11. **Receipt "paid to date" ignores reversals** — `modules/fees/service.ts:645`.
    - Fix: include `refund` rows, as `v_fee_balance` does.
12. **Dues disagree**: Reports read `v_dues` for every status; the Fees page only counts active and on-hold.
    - Fix: join registrations with status active / on_hold in `modules/reports/service.ts:101-103, 154`.

### Security & permissions (🔒)
1. ✅ ~~**Branch move takes up to 12 h**~~ — fixed: live branch on every request (`test:unit` covers the move).
2. **Transfer person match by mobile only** — `modules/registrations/transfer.ts:106,118-122`.
   - Fix: also match the name and DOB/e-mail, and refuse or ask when the record differs or already has its own login.
3. **Default grant gives DELETE / UPDATE on every new table** (`0001_rls_policies.sql:16`).
   - Fix: `REVOKE DELETE` (and `UPDATE` where rows never change) on `fee_remarks`, `registration_transfers`, `syllabus_changes` and `support_messages`, plus immutability triggers where needed.
4. **Branch matching shows full personal details to front desk and telecallers in every branch** — `modules/people/matches.ts`.
   - Fix: show name, branch and record type first; give the full details only on "Use these details"; audit and rate-limit the lookup.
5. **Syllabus approval is only enforced in code.**
   - `course_topics` / `course_syllabus_files` / `syllabus_changes` are writable by any staff role at the database level.
   - Fix: live tables writable by head office only; changes writable by their author.
6. **Help requests and offers** are `USING (true)` for all staff at the database level (`0061_teaching.sql:139,141`).
   - Fix: limit to the request's branch, trainers, or the offering trainer.
7. **Internal tickets** (including those for head office) can be read by the whole branch at the database level; only the code hides them.
   - Fix: an RLS policy for `kind = 'internal'` (raiser, assignee, manager, head office).
8. **CSV formula injection** in the API export (`modules/integrations/api.ts:158-163`).
   - Fix: prefix cells starting with `= + - @` with `'`.
9. **Note links** accept `javascript:` / `data:` (`modules/teaching/service.ts:315`).
   - Fix: allow `http(s)://` only.
10. **Notes "shared with trainers"** reach every staff role (`0061_teaching.sql:133`).
    - Fix: trainers / academic managers only.
11. **Loose id checks** give a 500 on bad addresses (`letters/[id]/[kind]/page.tsx:22`, `modules/portal/study.ts:96`).
    - Fix: validate with `z.string().uuid()`.

### Code quality
- `app/actions.ts` is 1,626 lines with ~200 server actions in one file. Split it per module (`modules/*/actions.ts`).
- Big files to split:
  - `components/student-portal.tsx` (875 lines), `components/settings-tabs.tsx` (643), `registration-new.tsx` (612), `enquiries-panel.tsx` (607);
  - `modules/fees/service.ts` (752), `modules/enquiries/service.ts` (682).
- Duplicated logic:
  - the dues query exists twice (`modules/fees/service.ts:566` and `:716`);
  - `getBalance` is called twice in a row in `applyDiscount`;
  - there are two list hooks (`use-local-list` / `use-paged-list`).
- Areas with no test:
  - payment reversal / refund, 2-step sign-in, API keys and webhooks;
  - leaderboards, trainer notes / tests, message-template sending.
- Fix or update the suites that already fail:
  - `test:ops`, `test:notify`, `test:student`, `test:concurrency` record payments as an accountant, who no longer collects fees (counselors do);
  - `test:lists` (lead delete checks), `test:rbac` (branch head promoting a head-office-made login), `test:branches` (expects the 7 seeded branches);
  - `test:auth` fails locally only because the dev DB admin password no longer matches `SEED_ADMIN_PASSWORD`.

---

## 4. What to ADD (in order)

1. **Fix the 🐞 money bugs 1–12 and the 🔒 items 1–3** (section 3) before going live.
2. **Daily database backup** (pg_dump to off-site storage) + a restore drill.
3. ✅ Excel / CSV / PDF export on every list (done). Next: collection and dues reports, attendance and internship lists.
4. **GST tax invoice**: CGST / SGST split, SAC code, its own invoice series per branch per financial year (or decide to drop GST).
5. **Online payment** (Razorpay / Cashfree / UPI) from the portal and a WhatsApp pay-link; the receipt comes from the same flow.
6. **WhatsApp provider set-up** for reminders, certificate issued, birthday, ticket replies (the queue is ready).
7. **Follow-up SLA for leads** with escalation and a page for it (reuse the ticket SLA).
8. **Expenses / petty cash** per branch → branch profit & loss.
9. **Staff attendance** (check-in / check-out), then payroll / trainer payouts.
10. **Notification inbox** (stored, read / unread) instead of live counts only.
11. **Demo-class booking** (a seat in a real batch, reminder, attended, feedback) and **walk-in tokens**.
12. **Pages for long lists**, and a phone-width card view for the big tables.
13. **Bulk actions** (assign leads, send reminders, move a batch).
14. **Unicode PDF font** (₹ and Punjabi / Hindi names) and a certificate template builder.
15. Campaigns / coupons with UTM tracking and ROI; events & workshops; anniversary wishes; biometric attendance.

---

## 5. Future features (to keep the panel future-proof)

- ⭐ **UPI AutoPay / e-mandate** for installments: fewer overdue fees.
- ⭐ **Installable phone app (PWA)** with push notifications: class today, fee due, new note, trainer replied.
- **Referral program**: each student gets a link; a reward or fee discount when a friend joins, recorded in the ledger.
- **WhatsApp chatbot**: course / fee / timing answers, books a visit or demo, creates the enquiry.
- **QR posters and tracked links per campaign** (newspaper, seminar, college visit): admissions and fees per campaign.
- **Student-at-risk alert**: falling attendance, low marks or overdue fees flagged to the academic manager before dropout.
- **Trainer feedback** after each module → a score per trainer (feeds the trainer index).
- **Badges** on the leaderboard: full attendance, top scorer, project of the month.
- **Counselor and telecaller targets** shown against the leaderboard.
- **Mock interviews** booked with trainers (extends Interview prep + Ask a trainer).
- **Doubt solver** in the portal: answers from course notes; harder questions go to Ask a trainer.
- **Alumni network**: where former students were placed; feeds referrals and success stories.
- **Parent login**: view-only attendance, fees and marks.
