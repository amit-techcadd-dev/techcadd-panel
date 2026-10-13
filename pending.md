# pending.md — what still needs fixing

Only the open security issues and the important bugs. Everything already fixed, and the feature wish-list, has been
removed (it is in the git history if needed). Mark an item done (or delete it) when it is fixed.

Legend: 🔒 security · 🐞 bug · ⚠️ must have before going live

---

## ⚠️ Before going live

1. **No database backup.** Nothing runs `pg_dump`. Set up a daily backup to off-site storage and test a restore.

---

## 🔒 Security

1. **Transfer matches the person in the new branch by mobile only** — `modules/registrations/transfer.ts:106,118-122`.
   A shared family number can attach the student to someone else's record or login.
   - Fix: also match name and date of birth / e-mail; refuse (or ask) when the record differs or already has its own login.
2. **Branch matching shows full personal details to front desk and telecallers of every branch** — `modules/people/matches.ts`.
   - Fix: show only name, branch and record type; give the full details on "Use these details"; audit and rate-limit the lookup.
3. **Help requests and offers are open to all staff in the database** — `USING (true)` in `0061_teaching.sql:139,141`.
   - Fix: limit to the request's branch, the trainers, or the offering trainer.
4. **Internal tickets (also those meant for head office) are readable by the whole branch in the database**; only the code hides them.
   - Fix: an RLS policy for `kind = 'internal'`: the raiser, the assignee, the branch manager, head office.
5. **Syllabus approval is enforced only in the code.** `course_topics`, `course_syllabus_files` and `syllabus_changes`
   can be written by any staff role at the database level.
   - Fix: live topics / files writable by head office only; a change writable by its author.
6. **Note links accept `javascript:` / `data:` URLs** — `modules/teaching/service.ts:315` (`z.string().url()` lets them through).
   - Fix: allow `http://` and `https://` only.
7. **Notes "shared with trainers" reach every staff role** — `0061_teaching.sql:133`.
   - Fix: trainers and academic managers only.
8. **CSV formula injection in the API export** — `modules/integrations/api.ts:158-163`.
   - Fix: prefix cells that start with `=`, `+`, `-` or `@` with `'`.
9. **Bad ids give a server error (500) instead of "not found"** — `app/letters/[id]/[kind]/page.tsx:22`, `modules/portal/study.ts:96`.
   - Fix: validate with `z.string().uuid()` first.

---

## 🐞 Important bugs (money and reports)

1. **A reversed payment's UPI / cheque reference cannot be used again** — `modules/fees/service.ts:96-97`.
   Re-entering a payment after a "wrong entry" reversal is refused as a duplicate.
   - Fix: leave reversed payments out of the duplicate check.
2. **Receipt "paid to date" ignores reversals** — `modules/fees/service.ts:641`.
   - Fix: count `refund` rows, as `v_fee_balance` does.
3. **Dues differ between Reports and the Fees page.** Reports read `v_dues` for every registration status; the Fees page
   counts only active and on-hold — `modules/reports/service.ts:101-103, 154`.
   - Fix: join registrations and keep status active / on_hold in Reports.
4. **Transferred students are counted twice** in graphs, the calendar and registration counts (`modules/reports/graphs.ts`,
   `calendar.ts`, `service.ts`: the new registration keeps the enrolment date) and in `collection.ts:48`.
   - Fix: leave out registrations that came in through an accepted transfer; count people by mobile.

---

## Tests that still fail

- `test:lists` (3 checks on deleting leads), `test:rbac` (a branch head promoting a login made by head office),
  `test:branches` (expects the 7 seeded branches): decide whether the code or the test is right, and fix one of them.
- `test:auth` fails only on this machine: the dev database's admin password no longer matches `SEED_ADMIN_PASSWORD` in `.env.local`.
