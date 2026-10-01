# insti.md — Techcadd Institute Management: SSOT Operating Plan

> **Purpose:** the single plan for how we build and run the multi-branch institute system:
> enquiry → admission/registration → fees → attendance → certificate.
> **Approach:** SSOT (Single Source of Truth) — every fact lives in exactly one place; everything else is derived.
> **Date:** 2026-09-30 · **Status:** PLAN — no backend exists yet.

---

## 0. Where we are today (audit of the repo)

| Asset | What it is | Verdict |
|---|---|---|
| `fildes.md` | The institute's **real** forms: Random call, Enquiry, Registration, Enquiry update, Registration update, Fees. | **Source of truth for fields and dropdown values.** |
| `project.md` | 20-year blueprint: stack, RBAC, modules, schema, 15-day plan. | **Architecture reference.** Sections 1–5 are the MVP; sections 6–7 are Phase 2. |
| `app/page.tsx` | One 150-line `'use client'` mockup. All data is hard-coded (Bandra West, Data Science, "Full Stack"…). Nothing persists. | **Throwaway prototype.** Keep the look, discard the data and structure. |
| `package.json` | Next 16, React 19, Tailwind 4, shadcn, Drizzle, pg, ioredis. | Good base. Missing: auth, zod, migrations config, queue. |
| Infra | Postgres + Redis already on Coolify (`.env.example`). `verify-infra.mjs` tests connectivity. | Exists. DB is on a public IP, so it needs an IP allowlist. |

**Mismatches found (these are exactly the SSOT problems to fix):**

1. Mockup departments and courses (Full Stack, Data Science, UI/UX) are **not** yours. Yours are: Basic & Accounting, CSE-IT, Graphic Designing, Digital Marketing, CAD/CAM, Video Editing, Robotics.
2. Mockup branches are Mumbai (Bandra West, Andheri, Powai). The blueprint uses Ludhiana (`LDH`). **Real branch list is needed** (see §12).
3. `fildes.md` repeats the same block (Current Status → Student/Working/Unemployed/Abroad → sub-fields) in Enquiry **and** Registration. Typing it twice means two copies that can disagree. See P2.
4. `fildes.md` lists the Department list in two different orders, and hard-codes it in each form. It must be one catalog.
5. "Enquiry Update" and "Registration Update" look like separate modules but are really **status changes on existing records**. See §4.
6. Two lockfiles (`package-lock.json` + `pnpm-lock.yaml`) and a `packageManager` of `pnpm@12.3.4`. Pick one (pnpm) and delete the other.
7. `@vercel/analytics` is installed but you are self-hosting on Coolify. Remove it.

---

## 1. SSOT principles (the rules every module follows)

| # | Rule | What it means in practice |
|---|---|---|
| P1 | **One owner per fact** | Each fact has exactly one owning table. Other tables store its `id`, never a copy of its value. |
| P2 | **One person, many roles** | A human is one row in `persons` (name, phones, email, DOB, father, address, occupation). An enquiry and a registration both point to that person. Entered once, corrected once, shown everywhere. |
| P3 | **Catalogs are data, not code** | Departments, courses, sources, qualifications, payment modes and status lists live in DB tables, seeded from `fildes.md`. UI dropdowns read them. Nothing is typed into a `<select>` by hand. |
| P4 | **Money is a ledger, not a field** | Never store an editable "paid" or "balance". Store append-only charges and payments. Balance = `sum(charges) − sum(payments)`, computed in a view. |
| P5 | **State changes are events** | Every status change writes a history row (who, when, from, to, why). "Current status" is only changed by the transition function. No free-form status edits. |
| P6 | **Derived values have one definition** | Attendance %, fee balance, dues aging and certificate eligibility are each a single SQL view. Dashboards, the student portal and the certificate gate all read the same view. |
| P7 | **Rules are config, not constants** | 80% attendance, 25% discount-approval limit, follow-up SLA hours live in a `settings` table (global default, per-branch override). |
| P8 | **One schema drives everything** | Drizzle schema → generated TypeScript types → zod validators → form fields. The UI never declares its own data shape. |
| P9 | **Numbers are minted by the database** | Enquiry, registration, receipt and certificate numbers come from per-branch, per-year DB sequences inside the same transaction as the record. Never client-side, never `max()+1`. |
| P10 | **Nothing is hard-deleted** | Soft-delete (`deleted_at`) plus `audit_logs`. Receipts and certificates are immutable; corrections are reversing entries or revocations. |

---

## 2. Domain map — who owns which fact

| Fact | Owner (only place it is written) | Derived / read elsewhere via |
|---|---|---|
| Who the person is (name, phones, DOB, father, email, address) | `persons` | Joined into enquiry, registration, receipt, certificate |
| Occupation snapshot (Student/Working/Unemployed/Abroad + its sub-fields) | `person_occupations` (latest row is current) | Pre-filled into Registration from the Enquiry |
| Branch identity and code | `branches` | Every table carries `branch_id`; RLS keys off it |
| Course, department, base fee, duration | `courses`, `departments` | Enquiry/registration store `course_id` only |
| Lead status and follow-ups | `enquiries` + `enquiry_events` | Dashboard funnel, telecaller queue |
| Enrolment (a person joining a course) | `registrations` | Student list, attendance, fees, certificate |
| What the student owes | `fee_ledger` (CHARGE / DISCOUNT rows) | `v_fee_balance` |
| What the student paid | `payments` → also `fee_ledger` (PAYMENT row) | `v_fee_balance`, receipts |
| When the next payment is due | `installments` | `v_dues_aging`, reminders |
| Presence in class | `attendance` | `v_attendance_pct` |
| Certificate eligibility | *nobody stores it* | `v_certificate_eligibility` (fees clear + attendance ≥ threshold + capstone approved) |
| Certificate authenticity | `certificates.verification_hash` | Public `/verify/[hash]` |
| Who did what | `audit_logs` | Compliance and debugging |

If someone asks "where do I edit X?", the answer is one row in this table.

---

## 3. Entity model (proposed schema)

`branch_id` is on every business table. All money is stored in **paise** (integer), never floats.

### Reference / config
- `branches` — id, code (e.g. `LDH`), name, gstin, address, phone, is_active
- `departments` — id, name, sort_order, is_active *(7 seeded from fildes.md)*
- `courses` — id, department_id, title, base_fee, duration_weeks, is_active
- `lookups` — id, kind, value, sort_order, is_active *(kinds: `enquiry_source`, `qualification`, `payment_mode`, `class_mode`, `not_joined_reason`, `disposition`)*
- `settings` — key, value, branch_id NULL = global

### People and access
- `users` — id, branch_id, name, email, password_hash, is_active
- `user_roles` — user_id, role *(super_admin, branch_manager, counselor, telecaller/front_desk, accountant, trainer, student)*
- `persons` — id, first_name, last_name, father_name, dob, phone, alt_phone, guardian_phone, email, address
  - **Dedup:** normalised phone is a unique-lookup key per branch. Entering a known number surfaces the existing person instead of creating a duplicate.
- `person_occupations` — person_id, type (student/working/unemployed/abroad), school_or_college, qualification, semester, job_role, company, skills, country, valid_from

### Admissions funnel
- `calls` — id, branch_id, person_id?, called_at, received_by, proposed_fee, department_id, course_id, status, remarks *(the "Random call" form; promotable to an enquiry)*
- `enquiries` — id, enquiry_no, branch_id, person_id, source_id, department_id, course_id, class_mode, proposed_fee, actual_fee, demo_by, assigned_to, expected_join_date, status, not_joined_reason_id, final_remarks
- `enquiry_events` — id, enquiry_id, at, by_user, from_status, to_status, follow_up_date, note *(covers Followups and "Enquiry update")*
- `registrations` — id, reg_no, branch_id, person_id, enquiry_id?, course_id, class_mode, enrollment_date, total_fee, kind (`NEW` | `UPGRADE`), status
- `registration_events` — same shape as `enquiry_events` *(covers "Registration update": Active / Discontinue / On Hold)*

### Fees (ledger)
- `fee_ledger` — id, registration_id, entry_type (CHARGE, DISCOUNT, PAYMENT, REFUND, ADJUSTMENT), amount (signed), ref_id, created_by, created_at — **insert-only**
- `installments` — id, registration_id, due_date, amount, status *(scheduled; settled by payments)*
- `payments` — id, registration_id, amount, mode_id, paid_at, txn_ref, received_by
- `receipts` — id, receipt_no, payment_id (1:1), pdf_object_key, qr_token — **immutable**

### Academics
- `batches` — id, branch_id, course_id, trainer_id, timing, start_date, capacity
- `batch_members` — batch_id, registration_id
- `sessions` — id, batch_id, date
- `attendance` — session_id, registration_id, present
- `assessments` — registration_id, kind (assignment / test / capstone), score, approved_by

### Credentials and audit
- `certificate_requests` — id, registration_id, status, blocking_reasons (jsonb snapshot), cleared_by
- `certificates` — id, cert_no, registration_id, issued_at, verification_hash, is_revoked, revoked_reason
- `documents` — id, owner_type, owner_id, kind (ID proof, photo…), object_key
- `notifications` — id, channel, template, to, status, sent_at
- `audit_logs` — id, user_id, branch_id, action, entity, entity_id, before/after (jsonb), ip, at

### Derived views (each has one definition — P6)
- `v_fee_balance(registration_id)` = charges − discounts − payments
- `v_dues_aging` = installments overdue, bucketed 0-15 / 16-30 / 30+
- `v_attendance_pct(registration_id)`
- `v_certificate_eligibility(registration_id)` → `{ fees_clear, attendance_pct, capstone_ok, blocking_reasons[] }`
- `v_funnel(branch_id, period)` — enquiries → demos → joined → registered

---

## 4. Workflows (mapped to `fildes.md`)

### 4.1 Random call → Enquiry → Registration

```
Random call ──(interested)──► Enquiry ──(Joined)──► Registration ──► Fees
   │                            │
   │                            ├─ Not Joined → reason: Will register soon
   │                            │                       Will take time to register
   │                            │                       Will confirm within N days
   │                            └─ Dead enquiry
   └─ (not interested) → closed, kept in call log
```

- **Random call:** date, first/last name, contact, alt contact, branch, qualification, college, call received by, proposed fee, department, course, status, follow-ups, remarks. Creates or matches a `person`; may convert to an enquiry with one click.
- **Enquiry:** captures the person **plus** occupation block, mode (Online/Offline), source, department, course, demo-by, proposed vs actual fee, lead assign, final remarks and follow-up date.
- **Joined:** *New registration* or *Upgrade*. Upgrade links to the student's earlier registration; fee history is not duplicated.
- **Registration:** pre-filled from the enquiry's person, occupation, course and fee. Adds enrolment date, father name, DOB, guardian contact, email and address. **No re-typing** (P2).

### 4.2 "Enquiry update" and "Registration update"
These are **not separate modules with separate tables**. They are one search box plus a guarded status transition:

| Screen | Search key | Allowed transitions | Writes |
|---|---|---|---|
| Enquiry update | Phone no. | → Dead enquiry, → Will take to register (+date) | `enquiry_events` row, then `enquiries.status` |
| Registration update | Registration ID | → Active, → Discontinue, → On Hold | `registration_events` row, then `registrations.status` |

Discontinue and On Hold require a reason. A discontinue also stops future installment reminders.

### 4.3 Fees
Per `fildes.md`: Registration ID, amount received, mode (Cash / Online / Card / Cheque), **next installment date and amount are mandatory**.

1. Registration created → `CHARGE` row for `total_fee` (any discount is a separate `DISCOUNT` row with an approver).
2. Accountant records a payment → in **one transaction**: `payments` row, `fee_ledger` PAYMENT row, `receipts` row with the next `receipt_no`, and the next `installments` row.
3. The receipt PDF is generated by a background job (BullMQ). The receipt number and record exist immediately; the PDF follows.
4. Balance is always `v_fee_balance`. It can never disagree with the payments, because it is not stored.
5. A wrong payment is fixed by a reversing `ADJUSTMENT` plus a new payment, never by editing.
6. When the final installment leaves balance = 0, no next-installment fields are required.

### 4.4 Attendance → Certificate
1. Trainer marks per-session attendance.
2. Student (or staff) raises a `certificate_request`.
3. The system reads `v_certificate_eligibility` and shows the exact blocker, e.g. *"Attendance 74% (need 80%)"* or *"₹4,000 pending"*.
4. When all clear, the Branch Manager approves with one click.
5. A certificate is generated with a hash and a public verify URL, and notification is queued.
6. A revoked certificate stays verifiable but shows **REVOKED**.

### 4.5 Inter-branch transfer
Same `person`, same `registration` history. Only `registrations.branch_id` changes, plus a `transfer` event and an ledger `ADJUSTMENT` if fees move between branches. History is preserved and no records are copied.

---

## 5. Roles and access

| Role | Can do | Sees |
|---|---|---|
| Super Admin | Branches, catalogs, settings, all users, cross-branch reports | All branches |
| Branch Manager | Approvals (discounts > limit, certificates, discontinue), branch reports | Own branch |
| Counselor | Enquiries, demos, follow-ups, convert to registration | Own assigned + branch enquiries |
| Front desk / Telecaller | Random calls, enquiries intake, follow-ups | Own calls and enquiries |
| Accountant | Payments, receipts, installments, dues | Branch financials |
| Trainer | Batch attendance, grading, capstone approval | Own batches |
| Student | Own timetable, fees, receipts, certificate status | Self only |

*(Front desk / Telecaller is added because `fildes.md` has "Call Receive By" and "Enquiry handler". Confirm in §12.)*

**Enforcement is layered (defence in depth):**
1. **Postgres RLS** on `branch_id`. Each request runs `SET LOCAL app.branch_id / app.role / app.user_id` inside its transaction via a single `withTenant()` helper. Super Admin gets a bypass policy.
2. **Server-side permission check** in every server action and route handler, via one `can(user, action, resource)` function.
3. **UI hides** what the user cannot do (cosmetic only, never the security layer).

---

## 6. Target application structure

```
app/
  (auth)/login
  (dashboard)/
    layout.tsx                # shell: sidebar, topbar, branch switcher (Super Admin)
    dashboard/
    calls/   enquiries/   registrations/   fees/
    students/   batches/   attendance/   certificates/
    reports/   admin/{branches,users,catalogs,settings}
  verify/[hash]/              # public certificate check
  api/webhooks/               # lead sources, payment gateway
modules/                      # ONE folder per domain (SSOT for that domain's logic)
  people/  enquiries/  registrations/  fees/  academics/  certificates/  notifications/
    schema.ts  service.ts  validators.ts  queries.ts  permissions.ts
lib/
  db/{client,schema,withTenant,migrations}
  auth/   audit/   numbering/   queue/   storage/
components/ui/                # shadcn
```

Rules: **UI → module service → DB.** Pages never query tables directly. Money logic exists only in `modules/fees`. Certificate eligibility exists only in the SQL view and is called from `modules/certificates`.

---

## 7. Tech decisions

Follow `project.md` §8 (keep them, they are sound) with these additions:

| Area | Decision |
|---|---|
| Framework | Next.js 16 (Route Handlers + Server Actions) for MVP; split out a service later only if load requires |
| DB | PostgreSQL 16 with RLS; Drizzle ORM; migrations committed to git, applied by CI, never by hand |
| Validation | zod, generated from the Drizzle schema where possible |
| Auth | Auth.js credentials, JWT carrying `user_id, role(s), branch_id`; argon2 hashing; lockout and rate limiting |
| Jobs | BullMQ on the existing Redis: receipt PDF, notifications, reminders, daily scheduler |
| Files | MinIO/S3 from the start for receipts, certificates and ID documents (skip `/public/uploads`; student ID must not be publicly served) |
| PDF | HTML/SVG → PDF in a worker; QR encodes the verify URL |
| Notifications | One adapter interface; WhatsApp Cloud API, MSG91/Twilio, SES, swapped by config |
| Payments | Cash/cheque/card manual entry first (matches `fildes.md`); Razorpay/Cashfree online later |
| Money | integer paise; INR formatting in one helper |
| Time | store UTC, display IST; **financial year Apr–Mar** for receipt numbering (GST) |
| Deploy | Coolify, Git push → staging → production |

---

## 8. Numbering scheme (all DB-generated, P9)

| Record | Format | Notes |
|---|---|---|
| Enquiry | `ENQ-{BR}-{YY}-{seq}` | per branch, per year |
| Registration | `REG-{YYYY}-{BR}-{seq}` | matches `project.md` example `REG-2026-LDH-0042` |
| Receipt | `RCP-{BR}-{FY}-{seq}` | **gapless**, per branch, per financial year |
| Certificate | `CERT-{BR}-{YYYY}-{seq}` + hash | hash = HMAC-SHA256 over cert data + server secret |

Implementation: a `number_sequences(branch_id, kind, period, last_value)` table, incremented with `UPDATE … RETURNING` in the same transaction as the record insert.

---

## 9. Build plan (vertical slices)

Build each slice all the way through DB → service → UI → tests before starting the next. Slice order follows your **real daily workflow** in `fildes.md`, not the blueprint order. Slices M1–M6 are the MVP; §8 of `project.md` is a compatible day-level breakdown.

| Slice | Deliverable | Done when |
|---|---|---|
| **M0 Foundation** | pnpm only; remove dead deps; Drizzle + migrations; `.env` review; DB IP allowlist; `withTenant`; audit helper; number sequences; CI; Coolify staging | A migration runs from CI on staging; a test proves RLS blocks cross-branch reads |
| **M1 Catalog and access** | Login, roles, `can()`, branches, users, departments, courses, lookups, settings. Seed `fildes.md` values | Super Admin creates a branch and user; that user sees only their branch |
| **M2 Enquiry desk** | `persons`, `calls`, `enquiries`, events, follow-ups, dedup by phone, Enquiry update screen, Random call queue | Full Random call → Enquiry → Not Joined/Dead flow works with real data and history |
| **M3 Registration** | Convert enquiry, pre-fill, `registrations`, Upgrade path, Registration update, documents upload | Enquiry converts to `REG-…` with zero retyping; status changes are logged |
| **M4 Fees and receipts** | Ledger, installments, payment form (next-installment mandatory), receipt PDF + QR, dues aging, reminders | Balance always equals payments; receipt numbers gapless; test attempts to edit a payment and fails |
| **M5 Academics and certificates** | Batches, attendance, capstone, `v_certificate_eligibility`, request/approve, public verify page | Ineligible student sees exact blocker; approved student gets a verifiable cert |
| **M6 Dashboards and hardening** | Cross-branch and branch dashboards from views; zod audit; rate limiting; backup and restore test; UAT | Every role walks lead → paid → certified and sees only its own scope |
| **Phase 2** | Walk-in tokens, demo scheduling, campaigns/coupons, events, helpdesk, biometric, Tally/Zoho, gamification, birthdays | After M6 is stable in production |

Replace the mockup incrementally: each slice swaps the fake array in `app/page.tsx` for real queries in the matching route. The stylesheet (`globals.css`) and shell layout are kept.

---

## 10. Data integrity and quality gates

1. **Migrations only** — no schema changes outside Drizzle migrations.
2. **DB constraints first** — NOT NULL, FK, CHECK (amount > 0), unique (`reg_no`, `receipt_no`, `cert_no`). Application validation is a second line, not the first.
3. **Ledger immutability** — DB trigger rejects UPDATE/DELETE on `fee_ledger`, `receipts`, `audit_logs`.
4. **Reconciliation job (nightly)** — assert `sum(payments) = sum(ledger PAYMENT rows)` per branch; alert on any mismatch.
5. **Tests that matter** — RLS isolation, balance arithmetic, gapless receipt numbering under concurrent payments, eligibility gate, status-transition legality.
6. **Backups** — daily Postgres dump to off-server storage, plus a **tested restore** before go-live.
7. **Observability** — structured logs, error tracking, job-failure alerts.

---

## 11. Data migration (existing records)

Assumption: current records are in Excel/paper. Before M2 go-live:
1. Export all existing enquiries, registrations and fee payments per branch.
2. Map columns to the schema (`fildes.md` field names make this straightforward).
3. Import via a one-off script that runs through the **same services** as the UI (so numbering, dedup and ledger rules apply), in a dry-run mode that prints rejects.
4. Existing registration IDs are imported as-is (`legacy_reg_no`); new ones follow §8.
5. Opening balances are imported as a single `ADJUSTMENT` per student so the ledger starts correct.

---

## 12. Open decisions (need your answer before M0/M1)

| # | Question | My recommendation |
|---|---|---|
| 1 | **Real branch list** (names, codes, GSTIN, address)? Mockup says Mumbai, blueprint says Ludhiana. | **Done 2026-10-01:** Ludhiana, Jalandhar, Amritsar, Chandigarh, Mohali, Hoshiarpur, Phagwara (migration 0023). Codes come from the city (LDH, JAL, ASR, CHD, MOH, HSP, PGW); new branches pick a city and get their code automatically. Addresses/phones to fill in Settings. |
| 2 | Full **course list with fees** per department? | Provide once; the Super Admin catalog screen edits it later. |
| 3 | Is a **student one person across branches** (transfer, upgrade)? | Yes, one `persons` row. |
| 4 | Should **Front desk/Telecaller** be a separate role from Counselor? | Yes, separate. |
| 5 | Is **GST** charged on fees (needs tax invoices, not plain receipts)? | **Decided 2026-10-01: no GST.** Plain fee receipts; GSTIN removed from the branch form. |
| 6 | Are **installments** always ad-hoc (as in `fildes.md`) or also from a fixed plan? | Ad-hoc plus optional plan generator. |
| 7 | Discount approval limit? Blueprint says 25%. | Keep 25%, stored in `settings`. |
| 8 | Attendance threshold 80% and who approves certificates? | Keep 80%, Branch Manager approves. |
| 9 | Online payments needed in MVP? | No — manual modes first, gateway in Phase 2. |
| 10 | Student portal in MVP? | Read-only fees and certificate status at M5; full portal later. |
| 11 | Data volume and current tool for records (Excel? Tally?) | Needed for §11. |
| 12 | Who holds DB/Redis credentials and is the public port 5433/6380 acceptable? | Restrict by firewall or private network before any real data is loaded. |

---

## 13. Immediate next actions

1. You answer §12 items 1, 2, 5 (branches, courses, GST). The rest have safe defaults.
2. Start **M0**: clean deps and lockfile, `lib/db` with `withTenant`, first migration (`branches`, `users`, `departments`, `courses`, `lookups`, `settings`, `audit_logs`, `number_sequences`) and RLS policies.
3. Seed `fildes.md` catalogs (7 departments, sources, payment modes, occupation types, not-joined reasons).
4. Start **M1**: login and branch-scoped shell, replacing the hard-coded "Priya Sharma / Bandra West" header.

**Document precedence when files disagree:** `fildes.md` (fields and values) > `insti.md` (plan and rules) > `project.md` (long-term vision) > mockup UI (illustration only).

---

## 14. Progress log

| Date | Slice | Status |
|---|---|---|
| 2026-09-30 | **M0 Foundation** | Done. Migrations applied on Coolify `techcadd-panel-postgres`; catalogs from `fildes.md` seeded; RLS, gapless numbering and append-only audit verified by `pnpm db:test` (11/11). |
| 2026-09-30 | **M1 Access (part 1)** | Done: argon2 login, signed-cookie session, Redis rate limit, route guard (`proxy.ts`), `can()` permission table, session-aware shell. Verified by `pnpm test:auth` (6/6), `pnpm test:unit` (11/11) and a browser login. |
| 2026-09-30 | **M1 (part 2)** | Partly done: branch admin (Settings) and super-admin acting-branch switcher. Still open: user management screens, catalog edit screens (courses need your list), real branch list. |
| 2026-09-30 | **M2 Enquiry desk** | Done for enquiries: persons deduped by phone, guarded status changes with history, real Enquiry / Enquiry Update screens. Verified by `pnpm test:enquiry` (15/15) and a browser run. Still open: Random Call screen, occupation shown on the enquiry detail, follow-up queue. |
| 2026-09-30 | **M3 Registration** | Done: convert enquiry (nothing retyped; personal details saved on the person), direct and Upgrade registrations, Registration Update with reasons and manager-only reactivation. `pnpm test:registration` 15/15. |
| 2026-09-30 | **M4 Fees and receipts** | Done except PDF/QR: append-only ledger, one balance view, installments with mandatory next date, gapless receipt numbers, discount approval rule, Fees screen. `pnpm test:fees` 19/19. Receipt PDF + QR and payment reminders are still open. |
| 2026-09-30 | **M5 Academics and certificates** | Done: batches with capacity, trainer-owned attendance, capstone sign-off, one eligibility view, request / approve / reject / revoke, HMAC-signed hash, public `/verify/[hash]`, Students / Attendance / Courses screens. `pnpm test:certificate` 22/22. |
| 2026-09-30 | **M6 (part 1) Dashboards and screens** | Done: real dashboard (12-month trend, follow-ups due, department split, money, recent activity), Reports (dues aging, funnel, lead sources, branch comparison), Random Call with one-click "Make enquiry", Users & Staff (temp password shown once), Settings (business rules editable by super admin), role-based menu. `pnpm test:ops` 30/30. |
| 2026-09-30 | **M6 (part 2)** | Done: printable certificate (3 themes), printable receipt with QR + public authenticity check, fee reminder engine (outbox, dedupe, provider adapters, daily job endpoint), grading, student portal with database-enforced isolation, health check, security headers, Dockerfile, real type-checked build, DEPLOY.md. |
| 2026-09-30 | **Deployed** | Live at https://erc.techcadd.com (Coolify, Dockerfile build from `feat/m0-m1-foundation`). Valid HTTPS, health check reports db + redis, daily reminder task (09:00) and daily database backup (02:00 UTC, first backup verified) configured, public DB/Redis ports closed. |
| 2026-09-30 | **Tested end to end** | `pnpm test:e2e:full` builds the production bundle, starts it, and drives real Chrome through the whole institute journey (36 steps, 7 logins: super admin, counselor, accountant, trainer, manager, anonymous visitor, student). It found and fixed two real bugs (first-batch selection in Attendance; registration form claiming an enquiry fee that did not exist). Development now has its own private PostgreSQL 16 (`pnpm dev:db`), separate from production. |
| 2026-09-30 | **Deep test + hardening** | Forced password change on first login, change/reset password, sessions revoked the instant a user is deactivated or a password changes (exact, no time window). Race-safe: 8 simultaneous payments never overpay, receipt/registration numbers stay gapless, 10 simultaneous entries of one phone make one student. Lists search and page on the server. Missing indexes found with 3,000 students / 75,000 attendance rows: main page 5.1s -> 0.6s. `pnpm test:all` 226 checks, `pnpm test:e2e:full` 42 browser steps (incl. XSS probe). Deployed. |
| 2026-10-01 | **Pending items closed (code)** | Nightly fee reconciliation job + `job_runs` log + super-admin **System alerts** (failed / stuck / not-run jobs, money mismatches; optional e-mail) and JSON logs. Registration **documents** (content-checked PDF/JPG/PNG/WebP, 5 MB, stored in Postgres, sandboxed). **Legacy import** (`pnpm import:legacy`, dry-run by default, rejects file, idempotent, opening balance as one adjustment). **Timetable** (batch days/times/room, trainer + room clash refusal, students see their classes). Server-generated **PDF** receipts and certificates (QR verified by decoding). HSTS + CSP. "All branches" totals skip deactivated branches. Backup **restore check** script and off-server backup steps (DEPLOY.md §6). **CI** on GitHub Actions. Found and fixed during testing: reconciliation regex, a too-wide student RLS draft, documents not actually sandboxed. |
| — | Remaining (needs you) | Merge to `main` and point Coolify at `main`; add the reconcile scheduled task and an S3 backup destination in Coolify, then run `ops/backup-restore-check.sh` on the server; connect an SMS/WhatsApp/email account; send the course list with fees; fill branch addresses/phones in Settings; export old records to CSV for the import. |

**Regression:** `pnpm test:all` = typecheck + 310 database checks (needs `pnpm dev:db`). `pnpm test:e2e:full` = ~50 browser steps (two steps that wait for a 3-second toast are timing-sensitive on a busy machine). Both run in CI on every push. `pnpm test:scale:seed` + `pnpm profile` for performance.


### Known gaps (honest list)
- Local development uses its own database (`pnpm dev:db`); production data is only reachable from inside the server.
- Off-server backups and the restore check are scripted/documented but must be switched on in Coolify and run once on the server (no Docker on the dev machine to try it).
- Reminder providers (MSG91, WhatsApp Cloud, SendGrid) and the alert e-mail are written but not exercised against live accounts.
- PDFs use the built-in PDF fonts: amounts print as "Rs.", and names in non-Latin scripts print as "?" (the on-screen print pages show them correctly).
- The app has no "mark course completed" action; `completed` is set only by the legacy import.
- No birthday/anniversary messages; no online payment gateway (Phase 2). No GST (decided: not charged).
- CI has been rehearsed locally on a fresh database but runs on GitHub only after the next push.
- Real courses are not loaded yet; branch addresses/phones are blank until filled in Settings.
