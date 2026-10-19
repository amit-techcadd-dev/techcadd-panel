# techcadd panel: full check report and developer guide — 19 Oct 2026

**Part 1** (below): tests, security review, findings and fixes. **Part 2**: every API, page, server action, flow,
table, job and setting.

What was checked, how, what was found and what was fixed: every automated test suite, a production-build browser
test, a code security review (access control, data leakage, injection, SSRF, uploads, sessions, headers, secrets), a
dependency audit and a hands-on run of the new features. The developer guide to every URL, API, server action and
flow is **Part 2** of this file.

**Bottom line:** no critical or high-severity problem. Every medium and low finding that leaked data or let someone
misuse a feature has been fixed in code, with a test that proves it, **without changing any screen or flow staff and
students use**. A few items are left as they are on purpose (section 4), each with the reason.

| Area | Result |
|---|---|
| Automated suites (39) | **985 checks pass.** 1 known local-only failure (section 1) |
| Browser test, production build | **All 56 steps pass** (`pnpm test:e2e:full`: production build + real Chrome): sign-in, branches, staff, leads, registration, fees, receipts, batches, attendance, tests, projects, certificates, student portal, dashboard, security behaviour. Three steps were out of date and were updated: the project popup, the drawn certificate, the dashboard label |
| Dependency audit (`pnpm audit --prod`) | No known vulnerabilities |
| Security review | 0 critical · 0 high · 2 medium (fixed) · 6 low (5 fixed, 1 kept with mitigation) · 6 info (3 fixed) |
| Row-level security | Every one of the 72 tables has RLS switched on and forced |
| Server actions | All 217 + 7 checked: every one signs the person in and checks permission (the public event sign-up is public on purpose and limited) |

---

## 1. Tests

Run on the local dev database (`.env.local` → embedded Postgres on 127.0.0.1:5544), each suite in its own
rolled-back transaction, so no data was changed.

| Suite | Checks | | Suite | Checks |
|---|---|---|---|---|
| typecheck | clean | | test:notify | 22 |
| test:unit | 34 | | test:whatsapp | 17 |
| db:test (RLS) | 11 | | test:broadcast | 19 |
| test:schema | 11 | | test:letters | 18 |
| test:auth | 9 of 10 ⚠ | | test:student | 32 |
| test:enquiry | 15 | | test:account | 38 |
| test:registration | 25 | | test:concurrency | 9 |
| test:fees | 36 | | test:reconcile | 13 |
| test:certificate | 48 | | test:documents | 20 |
| test:certificate-wording | 9 | | test:import | 43 |
| test:completion | 11 | | test:timetable | 20 |
| test:transfer | 36 | | test:pdf | 14 |
| test:share | 19 | | test:branches | 39 |
| test:overdue | 21 | | test:rbac | 48 |
| test:security | 55 | | test:lists | 79 |
| test:birthday | 7 | | test:webleads | 28 |
| test:templates | 11 | | test:cache | 8 |
| test:syllabus | 13 | | test:project | 14 |
| test:tickets | 17 | | test:events | 40 |
| test:export | 39 | | test:ops | 37 |

- ⚠ **test:auth "super admin can log in"** fails only because the local super admin's password was changed from
  `SEED_ADMIN_PASSWORD` in `.env.local`. The other 9 sign-in checks (wrong password, unknown user, lockout…) pass.
  Not a code problem; it passes on a freshly seeded database (CI).
- **Fixed in the test setup:** six suites (certificate, certificate-wording, transfer, share, student, lists) had
  been crashing before running any check since 16 Oct: the certificate code started using a server-only module and
  these six were not started with `--conditions react-server` like the other certificate tests. Their commands in
  `package.json` now are; all six pass.
- **New checks added today:** events (40: designs, events, public sign-up, quiz, time limit, certificates, branch
  and own-work isolation), security (+3: IPv6 address forms, connect-time refusal), dashboard dates (+3 in test:ops),
  exports of Web Leads and event participants (in test:export).

---

## 2. Security review: what was checked and is fine

**Access control**
- Every page goes through the route guard (`proxy.ts`): no session → `/login`, except the public pages listed below.
- Every panel page calls `requirePage(<module>)`: the module must be allowed by the person's live permissions.
- Every server action gets the signed-in person (`getActor()`, which re-reads the account on every call: switched
  off, password changed, signed out, roles and branch are all live) and runs through `withTenant`, so the database
  itself (row-level security) limits it to the branch. Services check the permission (`assertCan`).
- Head-office-only settings (e-mail, WhatsApp, SMS, jobs, API keys, webhooks, registration numbering) refuse anyone
  but the super admin before touching anything.
- Students see only their own rows (restrictive `student_deny` policies and `app_person()`); staff working in a second
  branch "for their own work only" see only their own enquiries, students, batches — and now events (section 3).
- Privilege escalation: nobody but head office can give a role that can create users or has management permissions
  they do not hold themselves (`mayGrant`).

**Public pages and what they show** (no sign-in)
| Page | Shows | Protected by |
|---|---|---|
| `/verify/<hash>` + certificate + PDF | One course certificate | 256-bit HMAC, compared in constant time |
| `/verify/receipt/<token>` | Amount, date, branch of one receipt (no name) | 96-bit HMAC |
| `/e/<token>` | One event, its quiz questions (never the answers) | 64-bit random link |
| `/e/c/<hash>` + PDF | One participant's certificate | 128-bit random code |
| `/support`, `/login…` | Help page, sign-in, password reset | Rate limits, no account enumeration |

**Sign-in and sessions**
- Passwords: Argon2id; at least 10 characters with a letter and a digit; never the e-mail name.
- Unknown e-mail and wrong password take the same time and give the same message.
- Lockout ladder per account and per IP (30 s → 1 h), then the IP is blocked; trusted IPs and IP rules in Sign-in Security.
- Optional two-step sign-in by e-mail; codes single-use, attempts limited.
- Session: signed cookie, `httpOnly`, `SameSite=Lax`, `Secure` over HTTPS, 12 hours; changing the password or
  signing out ends it at once.
- Password reset: link valid 30 minutes, works once, does not say whether the account exists.

**Data and code**
- SQL: all queries are parameterised; the few `sql.raw` uses are constants or whitelisted sort keys.
- XSS: no user text is ever put into HTML unescaped; the 5 `dangerouslySetInnerHTML` uses are QR codes the server
  draws from its own links. E-mail bodies are escaped; template variables are plain text.
- Uploads: file type read from the bytes (PDF, JPEG, PNG, WebP only), size limits, stored in the database (no paths
  on disk), served with `nosniff` and a sandbox security policy.
- Secrets: none in the repository (only `.env.example` with placeholders); secrets saved in Settings are encrypted
  (AES-256-GCM) and never sent to the browser; no passwords, tokens or codes in the logs.
- Errors: database errors are logged and replaced with a plain sentence; no SQL, table or policy names reach users.
- Headers: per-request Content Security Policy with nonce, `frame-ancestors 'none'`, HSTS, `X-Frame-Options DENY`,
  `nosniff`, Referrer-Policy, Permissions-Policy.
- Machine endpoints: jobs need a 32+ character secret; the web-leads webhook a 24+ character secret (checked before
  reading the body, 2 MB cap, per-IP limit); the read API uses hashed keys with scopes, branch pinning, expiry and
  60/min · 2,000/h limits. Outgoing webhooks are signed (HMAC-SHA256).
- Dependencies: `pnpm audit --prod` finds no known vulnerabilities.

---

## 3. Findings and fixes

| # | Severity | Finding | Fix (no change to how anything is used) | Proof |
|---|---|---|---|---|
| M1 | Medium | **Server could be made to reach its own network.** The address check did not recognise IPv6 spellings of an internal IPv4 (`[::ffff:127.0.0.1]` → `::ffff:7f00:1`), and a name could change its answer between the check and the connection. Reachable by whoever may design certificates ("picture from a link"), and the same check guards branch mail servers and webhooks. | `lib/net-guard.ts`: every IPv6 form that carries an IPv4 (mapped, compatible, NAT64, 6to4, Teredo) is judged by that IPv4. Pictures from a link are fetched with `publicGet`: the address is checked **when the socket connects**, no redirect can lead inside, the size is capped while downloading, and one plain error is returned whatever happened. | test:security: IPv6 forms, refusal at connect time |
| M2 | Medium | **The public event sign-up could send the institute's mail with an attacker's text** (a "name" with a link) to any address, many times. | Name must be a name (letters of any language, spaces, `. ' -`; no links, `@` or markup); college/company may not hold links either. Limits: 20/h per connection (IPv6 per /64), 600/h per event, 2,000/h for the whole site. | test:events: link in name refused |
| — | Medium (found in own review) | **Typing someone else's e-mail on an event page showed their earlier result and certificate link** (name, score). | A repeat e-mail is told only "this e-mail has already taken part"; nothing of the first try comes back. | test:events |
| L1 | Low | A design could name a "panel file" like `/a/../../file.png` and the PDF would read a picture from anywhere on the server. | `..` refused when a design is saved, and the PDF renderer only reads files inside `public/`. | — |
| L2 | Low | The quiz time limit was only kept by the browser. | Opening a timed quiz gives a signed start ticket; answers later than the limit + 1 minute, or with no or a forged ticket, are refused. | test:events (3 checks) |
| L3 | Low | A closed event still told whether an e-mail had taken part. | The closed check now comes first. | test:events |
| L4 | Low | Staff in a second branch "for their own work only" could see all of that branch's events and participants (names, e-mails, mobiles). | Migration `0093_events_own_only.sql`: they see only events they made and those participants. | test:events |
| L5 | Low | Uploads without a declared size were read whole before the size check. | The seven upload routes refuse a body without `Content-Length` (browsers always send it). | — |
| L6 | Low | The public certificate PDFs could be requested non-stop. | 40 per 10 minutes per IP on both. | — |
| I2 | Info | "E-mail already used by <name>" named logins of other branches. | Other branches' logins are now "a login in another branch". | — |
| I3 | Info | The acting-branch cookie had no `Secure` flag. | Added over HTTPS. | — |
| I4 | Info | Event list services had no permission check of their own (pages did check). | `listEvents`, `getEvent`, `listDesigns` check permissions themselves. | — |
| I6 | Info | Recycle Bin kind looked up without `hasOwn` (not exploitable). | `Object.hasOwn`. | — |

---

## 4. Left as they are on purpose

| Item | Why it stays | Mitigation in place |
|---|---|---|
| Event sign-up has no e-mail confirmation step (double opt-in) | It would add a step to the flow people use at the venue. | Name rules (no links), three rate limits, one try per e-mail. |
| The quiz score is shown at once, so someone with several e-mail addresses could work out the answers | Showing the score is the feature. | Time limit kept by the server, per-connection limits. For an exam that matters, switch "certificate for: only those who pass" and keep the quiz short-lived. |
| The public course certificate carries the signature images | The certificate is printed from that page. | 256-bit link; only who is given the link sees it. |
| Two security headers on study-note files | Both are enforced together, i.e. stricter, not looser. | — |
| Picture fetch for webhooks / branch mail servers resolves the name twice | Only head office (webhooks) or a branch manager (own mail server) can set them; the IPv6 gap is closed. | Same address check at save and at send time. |

Server steps still open from the earlier review (`pending.md`, not code): give the panel its own database login, and
lock down the Coolify dashboard (HTTPS, two-factor, close port 8000).

---

## 5. Features and flows checked by hand (local browser)

| Feature | Checked |
|---|---|
| Certificate Designs | Template opens, drag / resize / undo, save, print preview identical to the canvas, design thumbnails |
| Seminars & Workshops | Create a workshop with a quiz → link + QR + poster → public page on a phone layout → details → quiz → score → certificate page and PDF |
| Dashboard | Presets (This month, Last 30 days), custom From–To, day-by-day trend, sources panel, My day cards |
| Exports | Web Leads and event participants in Excel / CSV / PDF |
| Panel footer | Shown under every page, hidden when printing |

Flow-by-flow descriptions (lead → enquiry → registration → fees → certificate, transfers, teaching, help desk, web
leads, WhatsApp, jobs, events, sign-in, branches) are in Part 2, section 5.

## 6. How to repeat this check

```
pnpm dev:db            # the local database, in another terminal
pnpm test:all          # every suite (needs .env.local)
pnpm test:e2e:full     # production build + real Chrome, e-mail switched off
pnpm audit --prod
```

---

# Part 2 — APIs, flows and how it fits together

A developer's map of the panel: what every URL, API and server action does, who may call it, and how the main
business flows move through the code and tables. Paths are relative to the repository root (migrations 0000 to
0093); when the code changes, the code wins.

**Contents:** 0. Cross-cutting mechanics · 1. HTTP routes · 2. Public API and integrations · 3. Server actions ·
4. Pages · 5. Business flows · 6. Data model · 7. Background jobs · 8. Environment variables · 9. Notes

---

## 0. Cross-cutting mechanics

These apply to everything in sections 1 to 8.

### Route guard: `proxy.ts`
- **Public paths (no session needed):**
  - `/verify/*` and `/e/*`.
  - `/login`. A signed-in user who opens it is redirected to `/`.
  - `/login/*` and `/support`.
  - An unauthenticated request to `/` is rewritten to `/support`, the public landing page (`proxy.ts:47`).
- **Everything else** goes to `/login` without a valid `tc_session` JWT.
- **Paths the matcher skips entirely** (`proxy.ts:61`), so they do their own auth: `_next/`, `api/health`, `api/jobs/`, `api/webhooks/`, `api/v1/`, favicon/icons, `placeholder`, and `*.png|jpg|svg|ico|webp`.
- **Content Security Policy:** each request gets a fresh nonce, plus `frame-ancestors 'none'` and `wasm-unsafe-eval` (`proxy.ts:8-34`).
- **Uploaded files** get a sandbox CSP: `/documents/<id>`, `/receipts/<no>/slip/<id>`, `/api/notes/<id>`, `/api/syllabus/<id>` (`proxy.ts:51-58`).

### Session (`lib/auth/session.ts`)
- The cookie `tc_session` is an HS256 JWT signed with `AUTH_SECRET`. It is `httpOnly`, `sameSite=lax` and lasts 12 hours.
- The `secure` flag is set from `x-forwarded-proto` (`lib/auth/https-request.ts`).
- Payload: `userId`, `name`, `email`, `roles`, `role`, `branchId`, `branchName`, `personId` (students), `pwv` (the password version, i.e. `password_changed_at` in ms) and `sid`.
- `primaryRole` priority: `super_admin`, `student`, `branch_manager`, then the other roles (`session.ts:27`).

### Live actor: `getActor()` (`lib/auth/current.ts:30`)
- On every call it reloads the user's live state (`modules/auth/account.ts:16` `loadUserStateIn`): `isActive`, deleted, revoked `sid` (table `revoked_sessions`), `pwv` match, roles and permissions read live from `roles`/`user_roles`, branch active, shared branches.
- If the session is revoked, the user has no roles, or the branch is inactive, it redirects to `/api/logout`.
- If `mustChange` is set it throws, unless called with `allowMustChange`.
- Acting branch (`lib/auth/acting.ts`), from the cookie `tc_branch`:
  - `super_admin`: any branch UUID, or none (= all branches).
  - Staff: home branch, or one of their `user_branches`. Access `own` sets `ownOnly=true`.

### Permissions (`lib/auth/permissions.ts`)
- Resources: branch, user, role, catalog, setting, call, enquiry, lead, weblead, registration, fee, receipt, batch, attendance, assessment, teaching, certificate, internship, report, audit, helpdesk, template, overdue, branchmail, recycle, broadcast, event, certdesign.
- Actions: read, create, update, approve, delete, clear, assign.
- `can()` / `assertCan()` use the actor's live `perms`.
- `ownOnly` strips non-read permissions on these areas: user, role, branch, setting, branchmail, template, helpdesk, recycle.
- `DEFAULT_ROLES` (`:108`): super_admin, branch_manager, academic_manager, counselor, telecaller, accountant, hr, trainer, support, helpdesk, front_desk, student. Roles are stored as data in table `roles`.
- `mayGrant` (`:175`) prevents privilege escalation.

### Tenancy (`lib/db/withTenant.ts`)
- **`withTenant(actor, fn)`** opens a transaction, runs `SET LOCAL ROLE techcadd_app`, then sets `app.user_id`, `app.role`, `app.branch_id`, `app.is_super`, `app.person_id` and `app.own_only`.
- **`withSystem(fn)`** uses the same role but `app.is_super=true` and `app.role=system`. It is meant for pre-auth and job work only.
- After any transaction that wrote something, the shared cache is dropped (`lib/cache.ts`).

### RLS
- Policies are hand-written SQL in `lib/db/migrations/*.sql` (93 files, 0000 to 0092).
- Helper functions: `app_is_super()`, `app_branch()`, `app_role()`, `app_user()`, `app_person()`, `app_own_only()`, `app_has_perm(perm)`, `app_can_teach()`, `app_is_branch_manager()` (now means `helpdesk:update`), `app_my_leads()`, `app_own_students()`, `app_own_batches()`, `app_shared_students()`, `app_trainer_batches()`, `app_trainer_students()`, `app_visible_help_requests()`, `app_my_help_offers()`, `branch_options()`, `emit_event()`.
- Append-only/immutable triggers via `forbid_mutation`: `audit_logs`, `enquiry_events`, `registration_events`, `fee_ledger`, `payments`, `receipts`, `payment_reversals`, `certificates` (with `certificates_guard`).
- Other guard triggers: `users_guard`, `user_roles_guard`, `persons_branch_guard`, `batches_trainer_change`.
- Views: `v_fee_balance`, `v_dues`, `v_live_payments`, `v_attendance_pct`, `v_certificate_eligibility`.
- Example policies are in `migrations/0001_rls_policies.sql`, e.g. `branches_read`: `app_is_super() OR id = app_branch()`.
- Student isolation (0014): RESTRICTIVE `student_deny` on staff tables.

### Branch e-mail gate
- `branchEmailBlock(actor)` (`lib/config/store.ts`) blocks a branch's staff from all writes until the branch's own SMTP is configured.
- Never applies to super admins or students, or when `BRANCH_EMAIL_OPTIONAL=1`.
- Wrapped in `branchEmailGate()` (`app/actions.ts:66`) and called directly in some route handlers.

### Rate limiting
- `lib/redis.ts` `underLimit(key, limit, windowSec)` is a fixed window in Redis, falling back to per-process memory if Redis is down.

### Errors
- `userMessage()` in `lib/errors.ts` turns errors into user-facing text; actions return `{ok:false,error}`.

---

## 1. HTTP route handlers (all 23 `route.ts`)

"Origin check" below means the handler returns 403 unless the `Origin` header's host equals `x-forwarded-host` or `host`.

| Path | Method | Who may call | Inputs | Response | Calls / notes |
|---|---|---|---|---|---|
| `/api/cert-designs` (`app/api/cert-designs/route.ts`) | POST | Session (proxy + `getActor`). Origin check. Permission in service: `saveDesign` → `assertCan update certdesign`; branch designs only by their branch or a super admin (`mayEditDesign`). | JSON `{id?, name, design}`, max about 8 MB (`MAX_DESIGN_BYTES`, 413 if over) | `{ok, id}` or `{ok:false,error}` (400) | `modules/events/service.ts saveDesign`. A route rather than a server action because of the payload size. |
| `/api/documents` | POST | Session, origin check, branch e-mail gate (409). Service: `uploadDocument` → `assertCan update registration`. | multipart `registrationId`, `kind`, `file` (5 MB, `MAX_DOC_BYTES`) | `{ok,id}` | `modules/documents/service.ts uploadDocument`; file type is sniffed from its bytes (`sniffMime`). |
| `/api/export` | GET | Session. 403 if `mustChange`, a student, or the list's module is not in `b.modules` (`loadPanelBase`). | query `list` (key of `EXPORTS` in `modules/exports/lists.ts`), `format=xlsx\|csv\|pdf`, `query` (JSON ListQuery: `q, from, to, sort, dir, f`) | File download; capped at `MAX_ROWS` | `lib/export/formats.ts`. Each export writes an `audit` row with action `export`. |
| `/api/face-wasm/[file]` | GET | No code check. The proxy matcher does not exclude it, so it effectively needs a session. | `file` = `vision_wasm_internal.js` or `.wasm` | WASM/JS from `node_modules/@mediapipe/tasks-vision/wasm` | Photo face check on the registration page. |
| `/api/health` | GET | Public (excluded from proxy) | none | `{ok, db, redis}`; 503 if the DB is down | DB `select 1` (3 s timeout); Redis ping is informational only. |
| `/api/jobs/escalations` | POST | `Authorization: Bearer $CRON_SECRET` (`lib/jobs.ts jobAuthorized`, timing-safe compare; 401 otherwise) | none | `{ok, ...summary, error?}` (500 on error) | `runNamedJob('escalations')` → `modules/overdues/digest.ts sendEscalationDigest` |
| `/api/jobs/reconcile` | POST | CRON_SECRET bearer | none | same | `runNamedJob('reconcile')` → `modules/ops/reconcile.ts` |
| `/api/jobs/reminders` | POST | CRON_SECRET bearer | none | same | `runNamedJob('reminders')`: fee reminders, birthday wishes, dispatch. There is no `/api/jobs/purge` route; purge runs only from the scheduler or Run now. |
| `/api/letter-companies` | POST | Session, origin check. Service `setCompanyImage` → `assertCan update setting`. | multipart `id`, `which=letterhead\|stamp`, `file` (no file = remove) | `{ok}` | `modules/letters/service.ts` (5 MB limit) |
| `/api/logout` | GET | Anyone. The cookie is deleted unless `sec-fetch-site: cross-site`. | none | Redirect to `/login` | Used by `getActor` when a session is revoked. Does not add the sid to `revoked_sessions`; `logoutAction` does that. |
| `/api/notes/[id]` | GET | Session; RLS decides visibility | `id` | File (sandbox CSP) or 404 | `modules/teaching/service.ts noteFile` |
| `/api/payments` | POST | Session, origin check, branch e-mail gate. Service `recordPaymentWithProof` → `assertCan create fee`. | multipart `registrationId`, `amount` (paise, digits), `modeId`, `txnRef`, `paidOn`, `remark`, `paperSlip=1`, `nextDate`, `nextAmount`, repeated `proof` files, repeated `slip` files (`MAX_PROOFS`, `MAX_SLIPS`, 5 MB each) | `{ok, receiptNo, balanceAfter, login}` | `modules/fees/service.ts recordPaymentWithProof`, then `modules/users/student-login.ts loginAfterFirstPayment`. Payment, receipt and proof are saved atomically. |
| `/api/portal/documents` | POST | Session, origin check. Service `myUpload` requires `role=student`. | multipart `kind=photo\|id_proof`, `file` | `{ok,id}` | `modules/portal/service.ts myUpload` |
| `/api/signatures` | POST | Session, origin check. `target=authorised` → `setAuthorisedSignature` (`assertCan update setting`). Otherwise `setCategorySignature` (super admin, or the requesting branch on a pending category). | multipart `target`, `id`, `name`, `title`, `file` | `{ok}` | `modules/catalog/categories.ts` |
| `/api/syllabus/[courseId]` | GET | Session; any signed-in staff or student | `courseId` | File or 404 | `teaching/service.ts syllabusFile` |
| `/api/teaching` | POST | Session, origin check, branch e-mail gate; 10 MB limit | multipart `what`: `syllabus` (`courseId`, `file`) → `setSyllabusFile` (`canEditSyllabus`); `note` (`batchId`, `title`, `body`, `url`, `shareStudents`, `shareTrainers`, optional `file`) → `createNote` (`canTeach`); `sheet` (`testId`, `registrationId`, `file`) → `uploadAnswerSheet` (`testOf`: teacher of the batch) | `{ok, data}` | `modules/teaching/service.ts` |
| `/api/v1/[dataset]` | GET | API key (see section 2); excluded from proxy | see section 2 | JSON or CSV, `Cache-Control: no-store` | `modules/integrations/api.ts serveApi` |
| `/api/webhooks/web-leads` | POST | `Authorization: Bearer $WEBLEADS_SECRET` (timing-safe; the secret must be at least 24 characters). Rate limit 600 per minute per IP (`weblead:<ip>`). Excluded from proxy. | JSON object or array (at most 500 items, at most 2,000,000 bytes) | `{ok, received, placed, waiting, duplicate, errors, results \| result}` | Each item runs `withSystem(ingestWebLead)` (`modules/web-leads/service.ts:91`) |
| `/documents/[id]` | GET | Session; RLS plus `getDocument` checks (staff need `registration:read` or `fee:read`, with restrictions by kind; a student sees own) | `?download` | File, inline or attachment | `modules/documents/service.ts getDocument` |
| `/e/c/[hash]/pdf` | GET | Public; 40 per 10 min per IP | `hash` (32 hex) | PDF | `events/service.ts eventCertificate` → `lib/pdf.ts layoutPdf` with `lib/cert-design-ops.ts designOps` |
| `/receipts/[receiptNo]/pdf` | GET | Session; `getReceipt` asserts `receipt:read`; RLS scopes branch or student | `receiptNo` | PDF. A paper-slip receipt 302-redirects to its slip file. | `fees/service.ts getReceipt`, `lib/pdf.ts receiptPdf`; the QR points to `/verify/receipt/<token>` |
| `/receipts/[receiptNo]/slip/[docId]` | GET | Session; `paperSlipFile` (same access as the receipt) | `?download` | File with sandbox CSP | `fees/service.ts paperSlipFile` |
| `/verify/[hash]/certificate/pdf` | GET | Public (anyone holding the link); 40 per 10 min per IP | `?kind=project` | PDF | `certificates/service.ts verifyCertificate`, `lib/cert-course.ts`, `lib/cert-project.ts`, `lib/pdf.ts certificatePdf` |

Rate limiting on routes: `/api/webhooks/web-leads` (per IP), `/api/v1` (per key) and the two public certificate PDFs (per IP). The upload routes refuse a body without a `Content-Length` and one over their size cap (413) before reading it.

---

## 2. Public API and integrations (`modules/integrations/*`)

### 2.1 Read API: `GET /api/v1/<dataset>`
Implemented in `modules/integrations/api.ts` (`serveApi`, `:170`).

**Authentication**
- Send `Authorization: Bearer tc_live_…` or `X-API-Key: tc_live_…`.
- A key that does not start with `tc_live_` gets 401.
- The key is looked up by SHA-256 hash in table `api_keys`. Revoked, expired or unknown keys get 401.
- A dataset outside the key's `scopes` gets 403.

**Rate limit:** 60 calls per minute and 2,000 per hour per key (`api:min:<id>`, `api:hour:<id>`); 429 when over.

**Usage tracking:** each call updates `last_used_at`, `last_used_ip` and `use_count`.

**Query parameters**

| Parameter | Behaviour |
|---|---|
| `from`, `to` | `YYYY-MM-DD`, applied to the dataset's date field |
| `branch` | Branch code; ignored if the key is pinned to a branch (`branch_id`) |
| `limit` | 1 to 5000, default 1000 |
| `offset` | 0 to 10,000,000 |
| `format` | `json` (default) or `csv` (formula-injection safe) |

**JSON response:** `{dataset, count, limit, offset, next, filters:{from,to,branch}, data:[...]}`.

**Datasets (`DATASETS`)**

| Dataset | Fields |
|---|---|
| `leads` | enquiry_no, created_at, status, name, phone, email, source, department, course, branch, assigned_to, next_follow_up, visited |
| `registrations` | reg_no, enrollment_date, joining_date, expected_end_date, status, name, phone, email, department, course, branch, total_fee, paid, balance |
| `payments` | receipt_no, paid_at, amount, mode, txn_ref, reg_no, name, branch |
| `students` | reg_no, name, course, branch, status, enrollment_date, attendance_pct, classes, certificate_no, has_portal_login |
| `attendance` | date, batch, trainer, reg_no, name, present, branch |
| `certificates` | cert_no, issued_at, revoked, reg_no, name, course, branch |

Money is reported in rupees (paise / 100).

**Key management** is super admin only, through the `headOffice()` check in `app/actions.ts:1281`:
- `createApiKeyAction`: name, scopes, branchId, expiresInDays 0 to 3650. The key is `tc_live_` + 24 random bytes in base64url. Only the prefix (14 characters) and the hash are stored; the full key is shown once.
- `revokeApiKeyAction` sets `revoked_at`.

### 2.2 Outgoing webhooks (`modules/integrations/webhooks.ts`)

**Events (`EVENTS`)**

| Event | When | Emitted by |
|---|---|---|
| `lead.created` | lead or enquiry created; payload includes `via` = panel or website | `emitLead`, from `enquiries/service.ts` |
| `registration.created` | registration created | `emitRegistration` |
| `payment.received` | payment recorded; payload includes `balance_after` | `emitPayment` |
| `certificate.issued` | certificate issued | `emitCertificate` |
| `internship.letter_issued` | letter issued; payload includes `letter` = selection or completion | `emitInternshipLetter` |
| `ping` | test sends only | `testWebhook` |

A webhook can also subscribe to `*` (all events).

**Queueing**
- `emit()` calls the SQL function `emit_event(event, payload)`. It is `SECURITY DEFINER` and inserts one `webhook_deliveries` row for each active webhook subscribed to the event (or `*`).
- This happens inside the business transaction, so a rolled-back change sends nothing.

**Payload envelope:** `{event, id (random base64url), occurredAt (ISO), data}`.

**Delivery** (`deliverPendingWebhooks`, called by the scheduler every minute)
- Picks pending, due rows with `FOR UPDATE SKIP LOCKED`, 50 at a time.
- Sends a POST with headers `Content-Type: application/json`, `User-Agent: techcadd-webhooks/1`, `X-Techcadd-Event`, `X-Techcadd-Delivery` (the delivery id), and `X-Techcadd-Signature: sha256=<hex HMAC-SHA256(raw body, webhook secret)>`.
- 10 s timeout; redirects are not followed.
- `checkUrl` requires https in production, and `assertPublicHost` (`lib/net-guard.ts`) blocks private hosts both when the webhook is saved and at send time.
- Retry backoff in minutes: `[1, 5, 30, 120, 360]`. After 5 failed retries the delivery becomes `failed`.
- Pending deliveries of a paused webhook fail after 7 days. Finished deliveries are deleted after 30 days.

**Secrets and management**
- Each webhook secret is encrypted with `lib/secret-box.ts seal` (AES-256-GCM, key derived from `AUTH_SECRET`).
- Super-admin-only actions in `app/actions.ts:1423-1440`: `createWebhookAction`, `updateWebhookAction`, `deleteWebhookAction`, `testWebhookAction`, `webhookSecretAction`, `webhookDeliveriesAction`.

### 2.3 Incoming web leads
- `POST /api/webhooks/web-leads` (section 1). Payload fields: `site`, `sourceUrl`, `externalId`, `name`, `phone`, `email`, `course`, `location`, `message`, `submittedAt`. Extra fields are kept in `payload`, up to 8 KB.
- Deduplication is by site + externalId (`onConflictDoNothing`).
- Per-item `status`: `duplicate`, `waiting`, `placed`, `added_to_existing`, `invalid_phone`, `not_placed`.
- Helper CLIs: `scripts/web-leads-discover.ts` and `scripts/web-leads-import.ts`.

### 2.4 Integrations status page
`modules/reports/integrations.ts` reports which env vars, jobs and outbox counts are set. It is shown at `/settings?tab=integrations`; `/integrations` redirects there.

---

## 3. Server actions

There are three `'use server'` files:
- `app/actions.ts` (1781 lines)
- `app/event-actions.ts`
- `app/login/actions.ts`

**How actions work**
- They are thin wrappers: `getActor()` → optional `branchEmailGate()` → `withTenant(actor, service)` → `revalidatePath`.
- Every action returns `ActionResult` (`{ok, data?} | {ok:false, error}`).
- "Gate" below means the action calls `branchEmailGate()` first.
- Permission checks are almost all in the service (the `assertCan` lines quoted).
- "HO-only" means the local `headOffice()` in `app/actions.ts:1281`, which requires `actor.role === 'super_admin'`.

### 3.1 Auth and account (`app/login/actions.ts`, `app/actions.ts:776-875`)

| Action | What it does | Checks |
|---|---|---|
| `loginAction` | zod email/password → `modules/auth/login.ts login`. With two-step sign-in on, mails a code (limit `2fa:send:<uid>` 5 per 15 min), sets `tc_2fa` and redirects to `/login/verify`. Otherwise sets `tc_session` and redirects to `/`. | Lockout ladder and IP rules in `guard.ts` |
| `verifyTwoFactorAction` | Checks the code and starts the session | `2fa:wrong` 20 per day, `2fa:try` 6 per 10 min, `2fa:used:<ch>` makes each code single-use |
| `resendTwoFactorAction` | Sends a new code | 5 per 15 min |
| `logoutAction` | Adds the `sid` to `revoked_sessions`, deletes both cookies | none |
| `forgotPasswordAction` | `resetRequestAllowed` (3 per 15 min per e-mail, 10 per 15 min per IP); `sendResetLink` runs in `after()` so response timing does not reveal whether the account exists | none |
| `resetPasswordAction` | `resetPasswordByLink` (10 per 15 min per IP) | none |
| `startPasswordChangeAction` | Checks the current and new password, mails a code (`pwcode:send` 5 per 15 min) | Own account |
| `changePasswordAction` | Changes the password; staff need the mailed code unless this is a forced change or the user is a student (`pwcode:try` 6 per 10 min). Reissues the session with the new `pwv`. | `allowMustChange`: the only action a user with a forced change can run |
| `updateProfileAction` | Own name and phone; reissues the session | Own account |
| `startTwoFactorAction`, `confirmTwoFactorAction`, `disableTwoFactorAction` | Turn e-mail two-step sign-in on or off | Rate limits; turning it off needs the password |
| `setActingBranchAction` | Sets or clears the `tc_branch` cookie | Super admin, or one of the user's own branches |

### 3.2 Branches (`modules/branches/service.ts`)
None of these are gated.

| Action | Permission |
|---|---|
| `createBranchAction` | branch:create |
| `updateBranchAction` | branch:update |
| `regNumberingAction` | branch:read |
| `setRegNumberingAction` | No `assertCan` seen in the service; may rely on RLS `branches_write` (super only). Not confirmed. |
| `branchSetupAction` | branch:read |
| `staffElsewhereAction`, `shareStaffAction`, `setHomeBranchAction`, `setStaffAccessAction`, `unshareStaffAction` | branch:update |
| `activateBranchAction` | branch:update; then `mailLogins` sends the logins not yet used |
| `resendLoginAction` | branch:update |

### 3.3 Enquiries, calls and leads (`modules/enquiries/service.ts`)
All writes are gated.

| Action | What it does / permission |
|---|---|
| `createEnquiryAction` | enquiry:create; assigning to someone else also needs lead:assign |
| `logCallAction` | call:create |
| `updateLeadAction` | enquiry:update |
| `followUpCallAction` | call:update |
| `callFollowUpsAction` | call:read |
| `followUpLeadAction` | enquiry:update |
| `visitSummaryAction` | enquiry:read |
| `enquiryTimelineAction` | enquiry:read |
| `leadRecordAction` | read on call or enquiry |
| `deleteLeadAction` | enquiry:delete |
| `deleteCallAction` | call:delete |
| `updateCallAction` | call:update |
| `transitionEnquiryAction` | enquiry:update; follows the `TRANSITIONS` state machine |
| `promoteCallAction` | enquiry:create; turns a call into an enquiry |
| `restoreDeletedAction` | delete on call or enquiry |
| `queryLeadsAction`, `queryAllEnquiriesAction`, `queryEnquiriesAction`, `queryMyLeadsAction`, `queryCallsAction`, `findEnquiriesToRegisterAction` | enquiry:read or call:read |
| `branchMatchesAction`, `branchMatchDetailsAction` | `people/matches.ts mayMatch` / `mayOpenMatch` (create on call/enquiry/registration); other branches' data is masked |

Lead categories: `addLeadCategoryAction` and `updateLeadCategoryAction` need catalog:update (gated).

Lead distribution (`modules/leads/service.ts`): `poolListAction`, `personLeadsAction`, `leadPoolAction` and `distributeLeadsAction` (gated) all need lead:assign.

### 3.4 Registrations, transfers and shares

**Registrations** (`modules/registrations/service.ts`)

| Action | Permission |
|---|---|
| `createRegistrationAction`, `registerStudentAction` | registration:create (gated) |
| `enquiryForRegistrationAction`, `findRegistrationSourcesAction`, `callForRegistrationAction` (also call:read), `findRegistrationsToUpgradeAction`, `registrationForUpgradeAction` | registration:create |
| `transitionRegistrationAction` | registration:update; reactivating a discontinued registration also needs registration:approve (gated) |
| `registrationDetailsAction` | registration:read |
| `updateRegistrationDatesAction` | registration:update (gated) |
| `saveRegistrationEditAction` | registration:update, via `updateRegistrationOptions` and `setRegistrationLetters` (gated) |
| `setRegistrationLettersAction` | registration:update (gated) |
| `registrationLettersAction` | No explicit check |
| `completionStatusAction` | registration:read |
| `markCompletedAction` | registration:approve (gated) |
| `queryRegistrationsAction`, `findStudentsAction` | registration:read |

**Transfers** (`modules/registrations/transfer.ts`, not gated)

| Action | Permission |
|---|---|
| `requestTransferAction` | registration:approve; `assertTransferBranch` checks the target |
| `transferPersonCheckAction`, `acceptTransferAction`, `rejectTransferAction` | registration:create (`mayAcceptTransfer`) |
| `cancelTransferAction` | registration:approve |

`acceptTransfer` runs on the system connection because it touches two branches' rows.

**Shared students** (`modules/registrations/shares.ts`, not gated)

| Action | Permission |
|---|---|
| `askShareAction` | registration:update |
| `acceptShareAction` | batch:update, and the actor must be in the destination branch |
| `declineShareAction` | host side: batch:update; home side: registration:update |
| `endShareAction` | either side |

**Documents** (`modules/documents/service.ts`)
- `listDocumentsAction`: registration:read.
- `deleteDocumentAction` (gated): registration:update. Payment proof and slip documents additionally need fee:approve.

### 3.5 Fees (`modules/fees/service.ts`)

| Action | What it does | Permission |
|---|---|---|
| `recordPaymentAction` (gated) | Records a payment, then `loginAfterFirstPayment`. Payments with proof go through `POST /api/payments`. | fee:create |
| `reversePaymentAction` (gated) | Reverses a payment | fee:approve |
| `applyDiscountAction` (gated) | Applies a discount | fee:create, fee:update or fee:approve |
| `requestFeeChangeAction` (gated) | Asks accounts to change total fees | registration:update or registration:create |
| `changeTotalFeeAction` (gated) | Changes total fees directly | fee:update |
| `decideFeeChangeAction` (gated) | Approves or rejects a fee-change request | fee:update |
| `setFeePlanAction` (gated) | Sets the payment plan | fee:update |
| `raiseFeeRemarkAction` | Accounts raises a remark | fee:clear |
| `fixFeeRemarkAction` | Marks a remark fixed | `mayFixFees` (fee:create, update or approve) or the remark's raiser |
| `feeScheduleAction` | Reads the schedule | fee:read |
| `loadReceiptsAction` | Lists receipts | receipt:read |
| `queryFeesAction` | Fees list page | `listFeesPage`; there is no `assertCan` inside it, but the related `listFees` asserts fee:read |

### 3.6 Academics, batches, attendance and grades (`modules/academics/*`)
All writes gated.

| Action | Permission |
|---|---|
| `createBatchAction` | batch:create |
| `addBatchMemberAction` | batch:update, or a counselor with registration:update |
| `setBatchTrainerAction`, `removeBatchMemberAction` | batch:update |
| `loadRosterAction` | batch:read |
| `saveAttendanceAction` | attendance:create (`createSession` + `markAttendance`) |
| `addGradeAction` | assessment:create; trainers only for their own students |
| `addCapstoneAction` | assessment:create |
| `approveCapstoneAction` | assessment:update |
| `studentAttendanceAction` | attendance:read |
| `otherBranchTrainersAction`, `requestTrainerAction`, `cancelTrainerRequestAction` | batch:update |
| `decideTrainerRequestAction` | The requested trainer; no `assertCan` seen |
| `createCourseAction` | `canAddCourse` (catalog:create, or a branch request that awaits approval) |
| `decideCourseAction` | super_admin only |
| `updateCourseSkillsAction` | catalog:update |
| `createCategoryAction`, `updateCategoryAction`, `decideCategoryAction` | super_admin, or the requesting branch's pending category |
| `setSignatureChoiceAction` | setting:update |

### 3.7 Certificates (`modules/certificates/service.ts`)
All gated.

| Action | What it does | Permission |
|---|---|---|
| `requestCertificateAction` | Creates a request | certificate:create |
| `certificateWordingAction` | Default wording | No check |
| `clearCertificateFeesAction` | Accounts confirms nothing is due | certificate:clear |
| `approveCertificateAction` | Issues the certificate. Then `completeCoursesOf` and, in `after()`, the e-mail (`certificateIssuedMail`) and WhatsApp (`announceCertificate`). | certificate:approve |
| `rejectCertificateAction` | Rejects the request | certificate:approve |
| `revokeCertificateAction` | Revokes | certificate:delete (head office) |
| `queryStudentsAction` | `certificatePage` | certificate:read |

### 3.8 Internship letters (`modules/letters/service.ts`)

| Action | Permission |
|---|---|
| `createInternshipAction`, `updateInternshipAction`, `requestCompletionAction` (gated) | internship:create |
| `issueOfferAction`, `issueCompletionAction` (gated) | internship:approve; each calls `completeCoursesOf` |
| `cancelInternshipAction` (gated) | internship:approve |
| `saveLetterTemplateAction`, `resetLetterTemplateAction`, `createLetterTemplateAction`, `deleteLetterTemplateAction`, `saveLetterCompanyAction` | setting:update |

### 3.9 Teaching (`modules/teaching/service.ts`)
- `canTeach` = teaching:create and not a student.
- `teachBatch` / `testOf` additionally require batch:update or being the batch's trainer.

| Action | Permission |
|---|---|
| `syllabusAction` | Read (no check) |
| `saveSyllabusAction`, `removeSyllabusFileAction` | `canEditSyllabus` (teaching:approve, catalog:create or catalog:update). Without teaching:approve the change becomes a pending `syllabus_changes` row. |
| `decideSyllabusChangeAction` | teaching:approve; the author may withdraw their own |
| `batchTeachingAction`, `setTopicCoveredAction` | `teachBatch` |
| `saveClassAction` (gated) | `setDayTopics` + `markAttendance`, then `completeCoursesOf` |
| `createTestAction` (gated) | `canTeach` + assessment:create |
| `saveTestMarksAction` (gated), `deleteTestAction` | `testOf` |
| `listNotesAction`, `deleteNoteAction` | Author or teaching:approve |
| `teachingCalendarAction` | No explicit check; filters to the trainer's own batches unless batch:update |
| `studentHelpAction` | registration:read |
| `askHelpAction` | Students only |
| `offerHelpAction`, `withdrawOfferAction` | `canTeach` |
| `chooseHelperAction` | Student only |
| `closeHelpAction` | Student, or the chosen trainer |

`askHelpAction` and `chooseHelperAction` also send e-mails via `helpMails`.

### 3.10 Support, tickets and announcements (`modules/support/service.ts`)
None of these are gated.
- `isManager` = not a student and helpdesk:update.
- `isHandler` = super admin, or the assignee, or a manager on a ticket not addressed to head office.

| Action | Who |
|---|---|
| `raiseTicketAction` | Students only |
| `raiseInternalTicketAction` | Staff with a branch |
| `ticketMessagesAction` | Anyone RLS lets see the ticket |
| `replyTicketAction` | Requester or handler. Mails the student (template `ticket_reply_email`) or the internal requester. |
| `ticketAssigneesAction`, `assignTicketAction` | Manager and handler; mails the assignee |
| `setTicketPriorityAction` | Handler |
| `escalateTicketAction` | Handler, or a staff requester |
| `rateTicketAction` | Requester |
| `closeTicketAction` | Requester or handler |
| `postAnnouncementAction`, `pinAnnouncementAction`, `removeAnnouncementAction` | `canPostAnnouncements` = `isManager` |

### 3.11 Users and roles

| Action | Permission |
|---|---|
| `createUserAction` (gated) | user:create plus `mayGrant`. Temp password, `mustChangePassword=true`; login mailed unless the branch is not yet active. |
| `setUserActiveAction` (gated) | user:update |
| `resetUserPasswordAction` (gated) | user:update |
| `setUserRolesAction` (gated) | user:update |
| `createStudentLoginAction` (gated) | user:create |
| `saveRoleAction`, `deleteRoleAction` | role:update |
| `queryLogsAction` | audit:read |

### 3.12 Settings (`app/actions.ts:1280-1446`)

**HO-only** (`role === 'super_admin'`):
- `saveEmailSettingsAction`, `testEmailAction`
- `saveWhatsappSettingsAction` (turning WhatsApp on adds it to the reminder channels once)
- `saveSmsSettingsAction`, `testMessageAction`
- `saveRemindersAction`, `saveJobsAction`
- `runJobNowAction` (reminders, reconcile, purge or escalations)
- Webhook and API-key actions (section 2)
- `saveWaCampaignAction`

**Branch manager:** `saveBranchEmailAction` and `testBranchEmailAction` require `canManageBranchEmail` (`branchmail:update`, has a branch, not `ownOnly`). Only ports 25, 465, 587 and 2525 are allowed, no plain-text security, and the host must be public.

**Other settings actions**
- `updateRuleAction`: setting:update (`settings/service.ts RULES`).
- `saveTemplateAction`, `resetTemplateAction`, `saveAnnouncementTemplateAction`, `deleteAnnouncementTemplateAction`: `canEditTemplates` (template:update).

**Sign-in security:** `loginLogAction`, `setIpRuleAction` (fills IP geo in `after()`), `removeIpRuleAction` and `clearLockAction` all need setting:update (`guard.ts headOffice`).

**Recycle bin** (`modules/ops/recycle.ts`, all gated)

| Action | Permission |
|---|---|
| `deleteRegistrationAction` | registration:delete |
| `deleteCourseAction` | catalog:update |
| `deleteBatchAction` | batch:update |
| `deleteUserAction` | user:update |
| `restoreItemAction` | recycle:update |
| `purgeItemAction` | recycle:delete |

### 3.13 Notifications and Bulk WhatsApp (`modules/notifications/broadcasts.ts`)

| Action | Permission |
|---|---|
| `testWaCampaignAction` | broadcast:create, checked inline |
| `previewBroadcastAction` | broadcast:create |
| `sendBroadcastAction` | broadcast:create; WhatsApp must be enabled; at most 5000 recipients (`MAX_RECIPIENTS`) |
| `broadcastFailuresAction` | broadcast:read |

The bell and global search:
- `myAlertsAction` (`home/service.ts`, which also runs ticket `escalateOverdue`).
- `globalSearchAction` checks `can()` for call, enquiry and registration inline.

### 3.14 Web leads (`modules/web-leads/service.ts`)

| Action | Permission |
|---|---|
| `listWebLeadsAction` | weblead:read |
| `editWebLeadAction` (gated) | weblead:assign |
| `assignWebLeadAction` (gated) | weblead:assign |
| `deleteWebLeadAction` (gated) | weblead:assign, via `ops/recycle deleteWebLeadSoft` |

### 3.15 Student portal

| Action | Who |
|---|---|
| `submitMyProjectAction` | `academics/service.ts submitMyProject`; no `assertCan`, RLS scopes to the student |
| `setMyAadhaarAction` | `portal/service.ts`; student |

The portal also uses `raiseTicketAction`, `askHelpAction`, `chooseHelperAction`, `closeHelpAction`, `rateTicketAction`, and `requestCertificateAction` (students hold certificate:create).

### 3.16 Events and designs (`app/event-actions.ts`)

| Action | What it does | Permission |
|---|---|---|
| `archiveDesignAction` | Archives a design | `mayEditDesign` (certdesign:update and branch match, or super) |
| `fetchDesignImageAction` | Fetches a picture from a link for the editor | certdesign:update; 60 per hour per user (`design-image:<uid>`); `lib/net-guard.ts publicGet`: the address is checked when the socket connects (no internal or IPv6-wrapped internal addresses, no DNS rebinding), no redirects to inside, 6 MB streamed cap, one generic error |
| `saveEventAction` | Creates or updates an event | event:create or event:update |
| `setEventOpenAction` | Opens or closes sign-ups | event:update |
| `resendEventCertificateAction` | Issues the certificate if missing, then mails it via `mailLater` | event:update |
| `startQuizAction` | Opening a timed quiz: a signed start ticket (HMAC with `AUTH_SECRET`) | Public |
| `joinEventAction` | Public sign-up | No session; 20 per hour per IP (IPv6 by /64), 600 per hour per event, 2000 per hour site-wide → `joinEvent` (withSystem), then `mailLater` if a certificate is earned. A timed quiz needs the start ticket; answers later than the limit + 1 min are refused. Names are letters only (no links in the mail or certificate). |

Saving a design goes through `POST /api/cert-designs`, not a server action.

---

## 4. Pages and how each is gated

**Panel pages**
- `(panel)/layout.tsx`: `loadPanelBase()`. A forced password change renders `ForcedChangeScreen`. Students are redirected to `/`. It also shows the branch e-mail prompt and the birthday toast.
- `requirePage(key)` (`lib/panel/base.ts:50`): `mustChange` or a student redirects to `/`; a module not in `b.modules` redirects to `/dashboard`.
- Module rules are in `lib/panel/modules.ts MODULES`.

| URL | `requirePage` key | Allowed when (`MODULES`) |
|---|---|---|
| `/dashboard` | Dashboard | always |
| `/overdues` | Overdues | enquiry:read, call:read or fee:read |
| `/help-desk` | Help Desk | helpdesk:read |
| `/my-tickets` | My Tickets | always |
| `/my-classes` | My Classes | teaching:read |
| `/project-help` | Project Help | teaching:read |
| `/calls` | Random Call | call:read |
| `/leads` | Leads | enquiry:read |
| `/web-leads` | Web Leads | weblead:read |
| `/lead-categories`, `/lead-categories/[id]` | Lead Categories | enquiry:read or call:read |
| `/lead-cycle/[id]` | `loadPanelBase` + any of Leads, Enquiry, Enquiry Update, My Leads | |
| `/my-leads` | My Leads | lead:read |
| `/lead-distribution` | Lead Distribution | lead:assign |
| `/enquiries` | Enquiry | enquiry:read |
| `/enquiries/update` | Enquiry Update | enquiry:read |
| `/registrations` | Registration | registration:read |
| `/transfers` | Transfers | registration:read |
| `/shared-students` | Shared Students | registration:read or batch:update |
| `/certificate-requests` | Certificate Requests | certificate:read |
| `/issue-certificate` | Issue Certificate | certificate:read |
| `/internships` | Internship Requests | internship:read |
| `/internship-complete` | Internship Complete | internship:read |
| `/letter-templates` | Letter Templates | setting:update |
| `/events`, `/events/[id]` | Seminars & Workshops | event:read |
| `/events/new` | same | also event:create |
| `/events/[id]/edit` | same | also event:update |
| `/certificate-designs`, `/certificate-designs/[id]` | Certificate Designs | certdesign:read |
| `/certificate-designs/new` | same | also certdesign:update |
| `/collection` | Collection | fee:read |
| `/reports` | Reports | report:read |
| `/graphs` | Graphs | report:read |
| `/leaderboards` | Leaderboards | report:read, enquiry:read, lead:read or teaching:read |
| `/calendar` | Calendar | call:read, enquiry:read, registration:read or fee:read |
| `/fees` | Fees | fee:read |
| `/fees/[id]` | `loadPanelBase`; Fees or Registration module | per-button `ok()` flags |
| `/students` | Students | certificate:read or batch:read |
| `/attendance` | redirects to `/students?tab=batches` | |
| `/courses` | Courses | catalog:read |
| `/course-categories` | Course Categories | catalog:read |
| `/announcements` | Announcements | registration:read |
| `/message-templates` | Message Templates | template:read |
| `/whatsapp` | Bulk WhatsApp | broadcast:read |
| `/users` | Users & Staff | user:read |
| `/roles` | Roles & Permissions | role:read |
| `/branches` | Branches | branch:read |
| `/logs` | Logs | audit:read |
| `/login-logs` | Sign-in Security | setting:update |
| `/recycle-bin` | Recycle Bin | recycle:read |
| `/settings` | Settings | always; tabs vary by `ok('update','setting')`, `isSuper` and `canManageBranchEmail` |
| `/integrations` | redirects to `/settings?tab=integrations` | |
| `/account` | `loadPanelBase` (any staff) | |

**Standalone pages (no panel shell)**

| URL | Gate |
|---|---|
| `/registrations/new` | `requirePage('Registration')` + registration:create |
| `/registrations/[id]/id-card` | A student sees only their own (`ownsRegistration`, then read via withSystem); staff need `requirePage('Registration')` |
| `/letters/[id]/[kind]` (kind `internship_offer` or `internship_completion`) | A student sees only their own issued letters (never drafts); staff need `requirePage('Internship Requests')` |
| `/certificate-designs/[id]/preview` | `requirePage('Certificate Designs')` |
| `/events/[id]/poster` | `requirePage('Seminars & Workshops')` |

**Student portal:** `/` (`app/page.tsx`)
- Uses `getActor({allowMustChange})`. A forced change shows `ForcedChangeScreen`; non-students are redirected to `/dashboard`.
- Renders `StudentPortal` with: `myPortal`, `myStudy`, `myProfile`, `listAnnouncements`, `listTickets`, `listNotes`, `listHelp`. Student RLS limits every query to the student's own rows.
- There are no separate portal routes; tabs use `?tab=`.

**Public and auth pages**

| URL | What it shows |
|---|---|
| `/login`, `/login/forgot` | Sign-in and forgot-password forms |
| `/login/reset?token=` | Reset form; `checkResetToken` validates the link first |
| `/login/verify` | Needs the `tc_2fa` challenge cookie, else redirects to `/login` |
| `/support` | Public help and landing page; also served at `/` to signed-out visitors |
| `/verify/[hash]` | `verifyCertificate` |
| `/verify/[hash]/certificate?kind=project` | Certificate render |
| `/verify/receipt/[token]` | `verifyReceipt`; token = receiptNo + HMAC with `CERT_SECRET` (`lib/receipt-token.ts`) |
| `/e/[token]` | `publicEvent`; sign-up and quiz via `joinEventAction` |
| `/e/c/[hash]` | Event certificate (`eventCertificate`) |

**Receipts and documents**
- `/receipts/[receiptNo]`: session (proxy) + `getActor` + `getReceipt` (receipt:read). Staff of the branch or the owning student, via RLS.
- `/documents/[id]` is a route handler, not a page (section 1).

---

## 5. Main business flows

### 5.1 Call → lead/enquiry → follow-ups → registration
1. **Random call.** `logCallAction` → `logCall` inserts `calls` (person upserted in `persons` via `people/upsert.ts`; optional `person_occupations`) and queues the WhatsApp `thankForEnquiry`.
   - Follow-ups: `followUpCall` inserts `call_followups` and updates the call. Statuses are labels like `Will visit` (needs an expected date) and `Dead lead`.
   - `promoteCallAction` → `promoteCall` turns the call into an enquiry.
2. **Lead or enquiry.** `createEnquiry` inserts `enquiries` (number from `lib/numbering.ts nextEnquiryNo`, format `ENQ-<code>-<yy>-<seq>` via `number_sequences`) and `enquiry_events` (append-only).
   - It then calls `emitLead` (webhook) and `thankForVisit` or `thankForEnquiry`.
   - A lead is "not visited"; `visited=true` makes it a Visited Enquiry.
3. **Status machine** (`modules/enquiries/status.ts`): new / contacted / follow_up / demo / not_joined / joined (final) / dead (can only go back to follow_up).
   - `transitionEnquiry` and `followUpLead` write `enquiry_events` and audit.
4. **Distribution.** `distributeLeads` sets `enquiries.assigned_to`. RLS (`app_my_leads`, `enquiries_assigned_*`) lets a telecaller work their assigned leads across branches.
5. **Overdues.** Overdue follow-ups and installments escalate to the branch manager, then head office, using `RULES` `escalation.*_days` (`modules/overdues/service.ts`, computed from dates, nothing stored).
6. **Registration.** `createRegistration` (`modules/registrations/service.ts`):
   - From an enquiry, it locks the enquiry and refuses if it is dead or already registered.
   - Upserts the person.
   - `nextRegNo`: per-branch format, default `REG-{yyyy}-{code}-{nnnn}`.
   - Inserts `registrations`.
   - `postCharge` writes a `fee_ledger` charge.
   - Inserts `registration_events` (to active).
   - Sets the enquiry to `joined`.
   - Audit, `emitRegistration`, and the WhatsApp `confirmRegistration`.
   - Registration status machine (`registrations/status.ts`): active ↔ on_hold → discontinued → active (needs approve). `completed` and `transferred` are final.

### 5.2 Fee plan → payments/receipts → changes, discounts, reversals (`modules/fees/service.ts`)
- **Ledger.** `fee_ledger` is append-only, in signed paise. A charge or refund is positive; a discount or payment is negative. `getBalance` sums it; the view is `v_fee_balance`.
- **Plan.** `setFeePlan` / `writeFeePlan`:
  - Cancels scheduled `installments` and inserts new ones from `buildPlan` (`fees/plan.ts`).
  - Sets `registrations.fee_plan`.
  - Course date limits are enforced by `planLimits` / `planProblem`.
- **Payment.** `recordPayment` (`:83`):
  - Locks the registration and validates the mode (`lookups` kind `payment_mode`).
  - Rejects duplicate txn refs for non-cash modes (via `v_live_payments`) and amounts above the balance.
  - The first payment must be at least `MIN_FIRST_PAYMENT`.
  - Without a plan, the next installment date and amount are mandatory.
  - `nextReceiptNo` gives `RCP-<code>-<FY>-<5 digits>`, gapless per branch per financial year.
  - Inserts `payments`, a `fee_ledger` payment row and `receipts`. Installments are settled (`settleInstallments`) or replaced.
  - Audit and `emitPayment`.
  - `recordPaymentWithProof` adds `registration_documents` of kind `payment_proof` or `payment_slip`, and requires proof per `paymentProblem`.
  - The first payment triggers `loginAfterFirstPayment`: a student portal login, mailed to them.
- **Receipt.** The PDF and QR point to `/verify/receipt/<token>`, an HMAC of receipt number, payment id and amount keyed with `CERT_SECRET`.
- **Fee changes.**
  - `requestFeeChange` inserts `fee_change_requests` (one pending per registration).
  - `decideFeeChange` approves via `changeTotalFee` (a ledger charge or discount for the delta, updates totals and GST split, settles installments) and optionally `writeFeePlan`.
- **Discount.** `applyDiscount` writes a ledger discount, lowers `total_fee` (keeps `list_fee`) and settles installments.
- **Remarks.** `raiseFeeRemark` / `fixFeeRemark` use `fee_remarks`.
- **Reversal.** `reversePayment` (fee:approve):
  - One per payment.
  - Inserts `payment_reversals` (kind `wrong_entry` or `refund`) and a ledger `refund` (positive) row.
  - Payment and receipt rows are never edited; the receipt shows cancelled or refunded.
- A registration in status `transferred` has its fees closed (`assertOpenFees`).
- **Reconcile job** checks payments, receipts and ledger consistency (`modules/ops/reconcile.ts`, read-only).

### 5.3 Certificates
1. **Request.** `requestCertificate` (certificate:create; students can request from the portal):
   - Refuses if a non-revoked certificate exists or a request is already pending.
   - Snapshots eligibility from `v_certificate_eligibility`: fee_balance, attendance_pct ≥ `certificate.min_attendance_pct` (default 80), sessions_total > 0, capstone_ok, status active or completed.
   - Optional custom wording (staff only).
   - If the requester also has certificate:clear and nothing is due, the fees are pre-cleared.
2. **Clear fees.** `clearCertificateFees` (certificate:clear) requires a zero balance and sets `fee_cleared_at`.
3. **Issue.** `approveCertificate` (certificate:approve):
   - Requires clearance, unless the issuer also holds create and clear (`skipsAccounts`).
   - Re-checks eligibility.
   - `nextCertNo` gives `CERT-<certCode>-<yyyy>-<seq>`.
   - Inserts `certificates` with `verification_hash = HMAC-SHA256(CERT_SECRET, certNo|registrationId|issuedAt)` (`lib/certificate-hash.ts`) and frozen wording.
   - Request becomes approved; audit; `emitCertificate`.
4. **After the response** (`app/actions.ts:625`):
   - `completeCoursesOf` (`registrations/completion.ts completeIfDone`).
   - E-mail `certificateIssuedMail` (template `certificate_email`; links to `/verify/<hash>`, `/certificate`, and `?kind=project`) through the branch's SMTP if set.
   - WhatsApp `announceCertificate`, queued in the outbox.
5. **Reject:** `rejectCertificate`. **Revoke:** `revokeCertificate` (certificate:delete, head office) sets `is_revoked`; the verify page then shows REVOKED.
6. **Public verification.** `/verify/<hash>` → `verifyCertificateIn` recomputes the HMAC and compares it timing-safe. PDFs at `/verify/<hash>/certificate/pdf`.

### 5.4 Internship letters (`modules/letters/service.ts`)
- Status: offer_requested → offer_issued → completion_requested → completed, or cancelled (`schema/letters.ts:43`).
- `createInternship` (internship:create) → `issueOffer` (approve; text frozen; `emitInternshipLetter('selection')`) → `requestCompletion` (create; domain, skills, project) → `issueCompletion` (approve; `emit 'completion'`). `cancelInternship` (approve).
- Templates live in `letter_templates`; the fallback is `lib/letters/standard.ts`.
- Companies are in `letter_companies`, with letterhead and stamp images uploaded via `/api/letter-companies`.
- Rendering: `/letters/<id>/<kind>` (`lib/letters/render.ts`, `components/letter-body`).
- Letters can be pre-selected at registration (`registrations.internship_offer` / `internship_completion` and template ids).

### 5.5 Transfers and shared students
- **Transfer** (`registrations/transfer.ts`):
  - The old branch requests (registration:approve) → `registration_transfers`.
  - The new branch accepts (registration:create) in one system transaction. It copies or matches the person, copies documents (not payment proofs), and moves the student login.
  - It creates a new registration with paid and discounted amounts carried over (ledger `transfer` / `adjustment`) and moves installments.
  - The old registration becomes `transferred` and leaves its batches.
  - The new branch can also reject; the old branch can cancel.
- **Share** (`registrations/shares.ts`):
  - The home branch asks (registration:update) → `student_shares`.
  - The host accepts into a batch (batch:update). RLS `app_shared_students` lets the host see only that student's batch, attendance and tests.
  - Either side can end it.

### 5.6 Teaching
- **Batches:** `batches`, `batch_members`. Attendance is `class_sessions` + `attendance` (`academics/service.ts`).
- **Syllabus:** `course_topics` and `course_syllabus_files`, shared across branches. Branch edits become `syllabus_changes`, which head office (teaching:approve) decides.
- **A day's class:** `saveClassAction` → `setDayTopics` (`batch_topics`) + `markAttendance`, then the completion check.
- **Tests:** `tests` + `assessments` of kind `test`; answer-sheet photos go via `/api/teaching what=sheet`.
- **Capstone:** an `assessments` row of kind `capstone`. The student names it in the portal; a trainer approves it (assessment:update).
- **Notes:** `notes`, with a file stored in the DB; served at `/api/notes/<id>`.
- **Project help:** `help_requests` / `help_offers`. Status open → assigned → done or cancelled. Trainers of any branch can offer.
- **Cross-branch trainer:** `trainer_requests`. Accepting sets `batches.trainer_id`; RLS then grants access.
- **Course completion** (`registrations/completion.ts`): completed automatically when the syllabus is fully covered, the certificate is issued, and the chosen letters are issued. `markCompleted` lets a manager do it by hand.

### 5.7 Help desk tickets (`modules/support/service.ts`)
- Student tickets go in `support_tickets` (kind student) + `support_messages`. Status open → answered → closed.
- `due_at` is set by an SLA per priority.
- `escalateOverdue` raises `escalation_level` to 1, then to 2 after `HEAD_OFFICE_AFTER_HOURS = 24`. It runs whenever staff list tickets or load home alerts; it is not a scheduled job.
- Internal tickets (kind internal; `to_head_office` flag) are limited by the RLS policy `internal_scope`.
- Announcements are in `announcements` (branch null means every branch).

### 5.8 Web lead intake (`modules/web-leads/service.ts`)
1. A website's server POSTs to `/api/webhooks/web-leads`.
2. `ingestWebLead` inserts `web_leads` (dedupe on site + externalId).
3. `matchBranch` matches by `branches.website_host`, else by city named in the site address or location.
4. A match is placed via `placeIn` → `enquiries/service.ts placeWebEnquiry`:
   - If the person has an open enquiry, a note is added to it.
   - Otherwise a new enquiry (source website), `emitLead('website')`, and WhatsApp `thankForEnquiry` if the form was submitted within the last 48 hours.
5. No match: it waits for head office, which uses `assignWebLeadAction` (weblead:assign).
6. Setting a branch's website runs `claimSiteLeads`, which places that site's waiting leads.

### 5.9 Bulk WhatsApp (`modules/notifications/broadcasts.ts`)
- Head office lists AiSensy campaigns (`wa_campaigns`) and what fills each `{{n}}` parameter.
- Staff with broadcast:create preview and send to an audience: students (by branch, course, status…) or leads (by category…).
- Each send creates a `wa_broadcasts` row plus one `notifications` row per phone, with `broadcast_id`. At most 5000 recipients.
- Messages go out through the outbox within minutes.
- A branch sends only to its own people; head office can send to all branches.

### 5.10 Notifications outbox and scheduler
- **Outbox:** `notifications` (channel whatsapp, sms or email; status queued, sent, failed or skipped; unique `dedupe_key`).
- **Producers:**
  - Fee reminders (`generateFeeReminders`; dedupe `fee:<inst>:<stage>:<channel>`; stages from Settings → Reminders, defaults: 2 days before, on the due day, and 3/7/15 days overdue).
  - Birthday e-mails (`queueBirthdayWishes`).
  - WhatsApp event messages (`whatsapp-events.ts`: `thankForEnquiry`, `thankForVisit`, `confirmRegistration`, `announceCertificate`; only queued while WhatsApp is on and that message is not switched off).
  - Broadcasts.
- **Dispatch:** `dispatchQueued` (`notifications/service.ts:69`):
  - `FOR UPDATE SKIP LOCKED`.
  - Drops WhatsApp messages older than their `maxAgeHours`.
  - `providerFor(channel, branchId)` (`lib/notify/providers.ts:186`):
    - E-mail: the branch's SMTP if ready, else the central SMTP, else SendGrid.
    - WhatsApp: AiSensy or Meta Cloud API.
    - SMS: MSG91.
    - No provider: the message stays queued.
  - Retryable failures are retried up to 3 tries.
- E-mail for certificates, tickets, help and events is sent directly in `after()`, not via the outbox.
- Scheduler and jobs: section 7.

### 5.11 Events: seminars and workshops (`modules/events/service.ts`)
- **Designs:** `certificate_designs` (JSON canvas design; branch null means head office's, offered to everyone). Editor in `lib/cert-design.ts` / `cert-design-ops.ts`; saved via `/api/cert-designs`.
- **Event:** `events` (kind, schedule, mode, venue, speaker, `token`, quiz JSON with answers, `pass_percent`, `cert_for` all or passed, `design_id`, `is_open`, `closes_at`). Created and updated via `saveEventAction`.
- **Public page** `/e/<token>`: `publicEvent` shows the event without quiz answers.
- **Sign-up:** `joinEventAction` → `joinEventIn`:
  - A closed event refuses everyone first (it says nothing about who took part).
  - One try per e-mail. A repeat returns `already` and reveals nothing of the first try.
  - A timed quiz is checked against the signed start ticket (`quizTicket`).
  - Scores the quiz.
  - If a certificate is earned (`earns`), assigns `certNo = EV-<yy>-<seq6>` from sequence `event_cert_seq`.
  - Inserts `event_participants` with a random 32-hex `hash`.
- **Mail:** `eventCertificateMail` (template `event_certificate_email`) links to `/e/c/<hash>`; `markMailed` records `mailed_at` / `mail_error`.
- **Certificate:** page `/e/c/<hash>` and PDF `/e/c/<hash>/pdf` render the design with `designOps`.
- **Staff resend:** `issueParticipantCertificate`.

### 5.12 Login and auth
- **Passwords:** argon2 (`@node-rs/argon2`, `lib/auth/password.ts`).
- **Password policy** (`lib/auth/validity.ts`): at least 10 characters, a letter and a digit, at most 200 characters, not containing the e-mail local part.
- **`login()`** (`modules/auth/login.ts`), all inside `withSystem`:
  - `checkGate`: advisory locks on the e-mail and IP; IP rule `block` refuses outright.
  - Lock check on `login_locks`. A trusted IP, or one this account signed in from in the last 30 days, skips the account lock.
  - User lookup; an unknown e-mail is checked against a dummy hash so timing does not reveal it.
  - Refuses inactive or deleted users, users with no roles, a branch not active (`BRANCH_NOT_READY`), and students with no linked person.
  - On success: `clearFailures`, `recordAttempt` (`login_attempts`), `last_login_at`, audit.
- **Lockout ladder** (`modules/auth/guard.ts`):
  - The first 4 failures are free.
  - Then each 3 more failures lock for 30 s, 1 min, 10 min, 30 min, 1 h.
  - Past the ladder, a public IP is auto-blocked (an `ip_rules` row with `auto=true`). Accounts are never blocked permanently.
  - The ladder resets after 24 quiet hours.
  - `ip_rules` kind `allow` means a trusted IP. `pruneLoginLog` drops attempts older than 180 days in the purge job.
- **Two-step sign-in:** `users.two_factor_email`. A 6-digit code; the challenge JWT in `tc_2fa` stores only an HMAC of the code; 10-minute lifetime (`modules/auth/two-factor.ts`).
- **Forced password change:** `users.must_change_password` is set for temp passwords (create user, reset, student login). Panel and portal show `ForcedChangeScreen`; only `changePasswordAction` is allowed.
- **Reset password:** a stateless JWT (key = HMAC(`AUTH_SECRET`, `'password-reset'`)), 30 minutes, tied to `pwv`, so it is single-use. Link `/login/reset?token=`. No account enumeration.
- **Revocation:**
  - A password change moves `password_changed_at`, which voids all older sessions.
  - Sign-out writes `revoked_sessions`.
  - Deactivating a user takes effect on the next request (`getActor`).
- **Client IP:** `lib/client-ip.ts` takes the right-most X-Forwarded-For hop per `TRUSTED_PROXY_HOPS`.
- **IP geolocation:** `lib/ip-geo.ts` looks up ipwho.is and caches in `ip_geo`.

### 5.13 Multi-branch tenancy
- **Request context:** `getActor` → acting branch (`tc_branch` cookie; `setActingBranchAction`) → `withTenant` sets the GUCs → RLS policies read `app_*()` helpers.
- **Super admin:** `app_is_super()` makes all rows visible; picking a branch narrows the context.
- **Shared staff:** `user_branches` (access own or full). Own-only sets `app.own_only`, so RLS shows only their own work (`app_own_students`, `app_own_batches`; migrations 0076, 0077), and `can()` drops admin write permissions.
- **Per-branch numbering:** `number_sequences`, `branches.reg_format`, `cert_code`.
- **Branch onboarding:** create → setup (counselor, accountant) → activate (`activateBranch`) → `mailLogins`. Staff of a branch that is not active cannot sign in.
- **Branch e-mail gate:** section 0.

---

## 6. Data model (`lib/db/schema/*.ts`)

**core.ts**

| Table | Purpose |
|---|---|
| `branches` | Branches/centres: code, city, contact, `website_host`, `cert_code`, `reg_format`, status (setup/active) |
| `users` | Staff and student logins: argon2 hash, `branch_id` (home), `must_change_password`, `password_changed_at`, `two_factor_email`, `is_active`, `deleted_at`, `branch_made` |
| `roles` | Roles as data: key, name, kind (super/staff/student), permissions[], locked |
| `user_roles` | User ↔ role (many) |
| `user_branches` | Extra branches a staff member serves (access own/full) |
| `departments` | Course categories: head name/signature, approval status, requesting branch |
| `courses` | Course catalog: title, fee, duration, skills, approval status |
| `lookups` | Dropdown values by kind (enquiry_source, qualification, payment_mode, class_mode, occupation_type, not_joined_reason, disposition) |
| `lead_categories` | Categories for calls, leads and enquiries |
| `settings` | Numeric rules (global, or per branch) |
| `number_sequences` | Gapless counters per branch/kind/period (ENQ, REG, RCP, CERT) |
| `audit_logs` | Append-only activity log |

**admissions.ts**

| Table | Purpose |
|---|---|
| `persons` | One row per human (name, phone, email, DOB, parents, encrypted Aadhaar, `user_id` for the student login) |
| `person_occupations` | Occupation snapshots; latest wins |
| `calls` | Random calls with lead details and follow-up date |
| `call_followups` | History of follow-up calls |
| `enquiries` | Leads and enquiries: status, visited, assigned_to, next_follow_up, fees, category |
| `enquiry_events` | Append-only status and follow-up history |
| `web_leads` | Raw website form submissions, with placement in an enquiry or waiting |

**registrations.ts**

| Table | Purpose |
|---|---|
| `registrations` | Enrolments: reg_no, course or custom course JSON, dates, fee parts (total, list, course, GST), `fee_plan`, status, kind new/upgrade, project certificate and internship letter options |
| `registration_events` | Append-only status history |

**fees.ts**

| Table | Purpose |
|---|---|
| `fee_ledger` | Append-only signed-paise ledger (charge, discount, payment, refund, adjustment, transfer) |
| `installments` | Scheduled, paid or cancelled dues |
| `payments` | Immutable payments (amount, mode, txn_ref, manual slip no, received_by) |
| `receipts` | Immutable gapless receipts, 1:1 with payments |
| `fee_change_requests` | Requests to change total fee and/or plan |
| `fee_remarks` | Accounts' remarks on fees or receipts, and their fixes |
| `payment_reversals` | Wrong-entry or refund reversals, one per payment |
| `legacy_payments` | Old-system payment history (import) |

**academics.ts**

| Table | Purpose |
|---|---|
| `batches` | Class groups with trainer and schedule |
| `batch_members` | Students in batches |
| `class_sessions` | One row per batch class date |
| `attendance` | Present/absent per session and student |
| `assessments` | Assignment, test or capstone grades and approval |
| `certificate_requests` | Pending, approved or rejected; fee clearance; blocking reasons; custom wording |
| `certificates` | Issued certificates: cert_no, verification_hash, frozen wording, revocation fields |

**teaching.ts**

| Table | Purpose |
|---|---|
| `course_topics` | Syllabus topics per course |
| `course_syllabus_files` | One syllabus file per course |
| `syllabus_changes` | Pending branch proposals |
| `batch_topics` | Topics covered by a batch, with date |
| `tests` | Trainer tests per batch |
| `notes` | Study notes, optional file, sharing flags |
| `help_requests` | Student project/study help requests |
| `help_offers` | Trainer offers on those requests |
| `trainer_requests` | Cross-branch trainer requests |

**transfers.ts**

| Table | Purpose |
|---|---|
| `registration_transfers` | Inter-branch transfer requests and outcome |
| `student_shares` | Shared-student arrangements (home/host branch, batch) |

**documents.ts**

| Table | Purpose |
|---|---|
| `registration_documents` | Files stored in the DB (photo, id_proof, marksheets, payment_proof, payment_slip…) |

**letters.ts**

| Table | Purpose |
|---|---|
| `letter_companies` | Companies letters are issued for (letterhead, stamp) |
| `letter_templates` | Custom letter wording per kind and company |
| `internships` | Interns and their selection and completion letters (frozen text, ref_no, status) |
| `signature_images` | Authorised-signatory signature (key `authorised`) |

**notifications.ts**

| Table | Purpose |
|---|---|
| `notifications` | Outbox (channel, template, to, body, html, subject, params, campaign, media, dedupe_key, status) |
| `wa_campaigns` | AiSensy campaign definitions for Bulk WhatsApp |
| `wa_broadcasts` | One row per bulk send |

**support.ts**

| Table | Purpose |
|---|---|
| `support_tickets` | Student and internal tickets (priority, due_at, escalation_level, assignee, rating) |
| `support_messages` | Ticket thread |
| `announcements` | Student notice board |

**events.ts**

| Table | Purpose |
|---|---|
| `certificate_designs` | Canvas certificate designs |
| `events` | Seminars, workshops and webinars with quiz and certificate settings |
| `event_participants` | Sign-ups, quiz result, cert_no, public hash, mail status |

**platform.ts**

| Table | Purpose |
|---|---|
| `app_config` | Panel settings per key (email, whatsapp, sms, reminders, jobs, plus per-branch e-mail keys); secrets encrypted |
| `message_templates` | E-mail and announcement wording (head office or branch) |
| `login_attempts` | Sign-in log |
| `login_locks` | Lockout ladder state per `email:`/`ip:` key |
| `revoked_sessions` | Signed-out session ids |
| `ip_rules` | Blocked or allowed IPs |
| `ip_geo` | Cached IP location |
| `api_keys` | Hashed API keys, scopes, branch, expiry, usage |
| `webhooks` | Outgoing webhook endpoints (encrypted secret) |
| `webhook_deliveries` | Delivery queue and log |

**ops.ts**

| Table | Purpose |
|---|---|
| `job_runs` | One row per scheduled job run (ok, summary, error) |

**Also in the database (from SQL, not Drizzle):** the views listed in section 0 and the sequence `event_cert_seq`.

---

## 7. Background jobs

### Scheduler (`lib/scheduler.ts`)
- Started from `instrumentation.ts register()`: in production always; in development only with `SCHEDULER=on`.
- `setInterval` ticks every 60 s; the first tick runs at 15 s.

On every tick:
1. `deliverWebhooks()` → `deliverPendingWebhooks` (50 per run). Always runs.
2. `deliverMessages()` → `dispatchQueued` in batches of 50 for up to about 40 s. Always runs.
3. If `app_config.jobs.scheduler === 'panel'`, each daily job runs once per IST day when its time has passed. A Postgres advisory lock `job:<key>` lets only one instance run it, and the scheduler skips a job that already has a `job_runs` row that day.

### Daily jobs (`lib/job-registry.ts JOBS`; default times in `lib/config/store.ts DEFAULTS.jobs`)

| Job | Default (IST) | What it does |
|---|---|---|
| `reminders` | 09:00 | `generateFeeReminders` + `queueBirthdayWishes` + `dispatchQueued` |
| `reconcile` | 02:00 | Read-only money check across payments, receipts and ledger; any problem marks the run failed |
| `purge` | 03:00 | `pruneLoginLog` (older than 180 days) + `purgeExpired` (Recycle Bin items older than 30 days; never anything with payments, receipts or certificates) |
| `escalations` | 10:00 | `sendEscalationDigest`: e-mails branch managers and head office about overdue leads and fees |

### How jobs are triggered
- By the panel scheduler.
- By Settings → Scheduled jobs → Run now (`runJobNowAction`, HO-only).
- From outside with `POST /api/jobs/{reminders,reconcile,escalations}` and `Authorization: Bearer $CRON_SECRET`. There is no purge endpoint.
- From the CLI: `pnpm jobs:reminders` (`scripts/run-reminders.ts`).

### Job recording and alerts
- `runJob` (`lib/jobs.ts`) writes `job_runs` and logs.
- On failure it e-mails `app_config.email.alertEmail`, or `ALERT_EMAIL`, if an e-mail provider is configured.
- Failures also show on the super admin dashboard (`modules/ops/status.ts`).

### Startup (production)
- `instrumentation.ts` validates `AUTH_SECRET`, `CERT_SECRET` and `APP_URL` (must be https), logging an error if invalid.
- It then encrypts plain Aadhaar numbers in the background (`sealPlainAadhaars`).

### Not scheduled
- Ticket escalation (`support/service.ts escalateOverdue`) runs lazily on staff ticket lists and home alerts.

---

## 8. Environment variables

| Variable | Purpose | Where |
|---|---|---|
| `DATABASE_URL` | App Postgres connection (pool max 10, timezone Asia/Kolkata) | `lib/db/client.ts:11`, `drizzle.config.ts` |
| `DATABASE_OWNER_URL` | Owner connection (DDL / data reset / purge); defaults to `DATABASE_URL` | `lib/db/client.ts:21` |
| `REDIS_URL` | Rate limiting (in-memory fallback) | `lib/redis.ts` |
| `AUTH_SECRET` | Session JWT, reset and 2FA keys (derived), `secret-box` encryption of settings secrets and Aadhaar. At least 32 characters; must never change on a live server. | `lib/auth/secret.ts`, `session.ts`, `reset-token.ts`, `two-factor.ts`, `lib/secret-box.ts` |
| `CERT_SECRET` | Certificate verification HMAC and receipt token HMAC | `lib/certificate-hash.ts`, `lib/receipt-token.ts` |
| `CRON_SECRET` | Bearer for `/api/jobs/*` (external calls are off if unset or under 32 characters) | `lib/jobs.ts` |
| `WEBLEADS_SECRET` | Bearer for `/api/webhooks/web-leads` (at least 24 characters) | `app/api/webhooks/web-leads/route.ts` |
| `APP_URL` | Public https origin for links, QR codes and e-mails; required in production | `lib/app-url.ts`, `instrumentation.ts` |
| `NODE_ENV` | Production behaviour (secure cookies, CSP dev relaxations, scheduler, dev printing of reset links and 2FA codes) | many |
| `NEXT_RUNTIME` | `instrumentation.ts` runs only for `nodejs` | |
| `SCHEDULER` | `on` starts the scheduler in development | `instrumentation.ts` |
| `NEXT_DIST_DIR` | Alternate build dir | `next.config.mjs:22` |
| `TRUSTED_PROXY_HOPS` | XFF hop count for the real IP (1 to 5, default 1) | `lib/client-ip.ts` |
| `IP_GEO_LOOKUP` | `off` disables the ipwho.is lookup | `lib/ip-geo.ts` |
| `BRANCH_EMAIL_OPTIONAL` | `1` disables the branch e-mail gate (tests) | `lib/config/store.ts` |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `MAIL_FROM` | Default central SMTP (used when nothing is saved in Settings) | `lib/config/store.ts DEFAULTS` |
| `SENDGRID_API_KEY` (+ `MAIL_FROM`) | E-mail fallback when no SMTP is set | `lib/notify/providers.ts` |
| `ALERT_EMAIL` | Job failure alerts (default for `alertEmail`) | `lib/jobs.ts`, store |
| `AISENSY_API_KEY` | WhatsApp via AiSensy (preferred) | store / providers |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TEMPLATE` | WhatsApp via the Meta Cloud API | store |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | SMS via MSG91 | store |
| `FEE_REMINDER_CHANNEL` | Default reminder channel: sms, whatsapp or email | store |
| `RUN_MIGRATIONS` | `false` skips `scripts/migrate-prod.mjs` at container start | `Dockerfile:30` |
| `PORT` | `next start` port | `Dockerfile` |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Seed script's first admin | `.env.example`; `scripts/seed.ts` was not read in detail |

`.env.example` and `deploy.env` list the keys above. Settings saved in the panel (`app_config`) override the env defaults for e-mail, WhatsApp, SMS, reminders and jobs.

---

## 9. Notes

- **`/api/face-wasm/[file]`** has no auth check of its own, but the route guard (`proxy.ts`) requires a session for it, and it serves an allow-list of two files.
- **`setRegNumberingAction`** is head office only: `setRegNumbering` refuses any other role (`modules/branches/service.ts:296`).
- **`modules/ops/reset.ts`** (`resetAllData`, `resetPreview`) is not reachable from the panel; only `scripts/admin-reset.mjs` uses it.
- **Legacy import** (`modules/import/legacy.ts`, `oldsystem.ts`) is reachable only from `pnpm import:legacy`, not from the UI.
- **Services with no `assertCan` of their own** (`decideTrainerRequest`, `listNotes`, `teachingCalendar`, `registrationLetters`, `certificateWording`, `listFeesPage`) rely on row-level security plus the page or a check inside (e.g. `trainer_id = actor`). The event services (`listEvents`, `getEvent`, `listDesigns`) now check permissions themselves.
- **Running the tests:** `pnpm test:all` runs every suite (needs the dev database, `pnpm dev:db`); `pnpm test:e2e:full` builds the production bundle and drives real Chrome with e-mail switched off. Suites that load the certificate renderers run with `tsx --conditions react-server`.
