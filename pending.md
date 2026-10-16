# pending.md — what still needs fixing

Only the open security issues and the important bugs. Everything already fixed, and the feature wish-list, has been
removed (it is in the git history if needed). Mark an item done (or delete it) when it is fixed.

Legend: 🔒 security · 🐞 bug · ⚠️ must have before going live

---

## ⚠️ Before going live

1. **Turn on the database backup on the server (you are doing this) (a few clicks in Coolify; the app cannot do it).** Steps in `DEPLOY.md` §6:
   Coolify → Settings → S3 Storages → add a bucket (Cloudflare R2 / Backblaze B2 have free tiers) → on `techcadd-panel-postgres` →
   Backups → daily `0 2 * * *`, tick "Save to S3", keep 14 days. Then run `ops/backup-restore-check.sh` once on the server
   to prove a restore works (and monthly from cron).
2. **Bring over the old system's data (per branch)** — see the next section.
3. **WhatsApp through AiSensy: only the key is left.** Code done; all five templates approved and their
   API campaigns Live in AiSensy (names in `lib/notify/whatsapp.ts`). Left: paste the project's API Campaign Key in
   Settings → WhatsApp & SMS → Save (pasting it switches WhatsApp on; saving it on adds WhatsApp to the fee reminders),
   then send a test.
   The key is shared with the CRM that sends the `crm_*` campaigns: use its existing key; regenerating it stops that CRM.
   Unused templates to delete in AiSensy: `techcadd_fee_reminder`, `techcadd_student_login`,
   `techcadd_registration_confirmed` (Meta refuses a login, or a pointer to login details, as "authentication").
   Bulk WhatsApp (done): head office lists AiSensy API campaigns in Settings → WhatsApp campaigns (what fills each
   {{n}}); Bulk WhatsApp (/whatsapp, permission broadcast:create, given to branch managers) sends one to students
   (status, fees due / overdue, course, dates) or leads (calls / leads / visited, lead category, interested, dates).
   Ideas later: schedule a send for a time; an opt-out list (people who replied STOP in AiSensy).

4. **Internship letters for other companies: the letterheads.** Interns can be taken on by techcadd, Syntax Developer,
   Zabi Technologies or Xair Robotics (Letter Templates → Companies; add more there). The three others print on a plain
   letterhead with their name and no stamp until theirs are uploaded there (letterhead: a full A4 page image; stamp:
   PNG). Waiting for the correct letterheads (and stamps) from the user.

## Old system import (to do, per branch)

**Trial done (13 Oct 2026, nothing saved)** on the real Jalandhar and Hoshiarpur data:
Jalandhar 3,071 of 3,201 students (96%) and 5,416 payments; Hoshiarpur 2,502 of 2,585 (97%) and 4,171 payments.
Review lists (who was refused and why, numbers used twice, payments to check): `D:\Techcadd-prpject-web-app\old-data-review\`.

Decide / fix before the real import:
- Course types with no department here: Interior Design (13), IACD (3), "10" (3) in Jalandhar; Spoken English (17), IELTS (11) in
  Hoshiarpur — create the departments or say which department each belongs to (`--map`).
- Students sharing a mobile with a different-named student (41 + 40): give one of them their own number in the old system.
- No fee and nothing paid in the old record (50 + 13), invalid or foreign mobiles (~20 + 2), 1 with no name.
- Money to look at: possible double entries (17 + 12), old "paid" differing from the payments (31 + 7), paid more than the fee (38 + 16).
- Other branches (Maqsudan, Kot Fatuhi, Jalandhar 2nd, Phagwara, gangatech, Ludhiana, fp): Chrome blocked the extra downloads —
  allow "automatic downloads" for techcadd.com, then their trial can run the same way.
- Where the real import goes (production through an SSH tunnel, DEPLOY.md §9), once the above is settled.

Steps for each branch: Branches → Registration numbers (e.g. `TCD/4002/{n}`) → export the branch table and `fee` as CSV →
`pnpm import:legacy --branch <CODE> --as <head office e-mail> --old-registrations <file> --old-fees fee.csv [--map map.csv]`
(dry run) → the same with `--commit`. Old centre codes: 4001 Jalandhar, 4002 Hoshiarpur, 4003 Maqsudan, 4004 Kot Fatuhi,
4005 Jalandhar (2nd), 4006 Phagwara, 4007 gangatech, 4008 Ludhiana, 4009 Mohali.

---

## 🔒 Security

Second review (14 Oct 2026): the code fixes are done and `pnpm test:security` checks them. Two steps on the server are left:

1. **Give the panel its own database login** (`DEPLOY.md` §3a). The live app still signs in as `postgres`, which can turn
   off row-level security and run programs on the database server. Coolify → `techcadd-panel` → Terminal →
   `node scripts/create-db-login.mjs`, then in Environment Variables add `DATABASE_OWNER_URL` = the current
   `DATABASE_URL` and set `DATABASE_URL` = the printed URL, and redeploy.
2. **Lock down Coolify** (`DEPLOY.md` §3b). The dashboard answers on plain `http://200.234.38.152:8000`: give it an
   HTTPS domain, switch on two-factor sign-in, and close port 8000 to everyone but the office.

Left as they are, on purpose:
- Discounts have no limit for whoever takes payments (the earlier decision; every discount is logged and accounts can remark on it).
- Signature images and letter templates can be read by every login (they are printed on certificates and letters anyway).
- `emit_event` can queue an event from any branch transaction (that is how webhooks are fed).

---

## 🐞 Important bugs (money and reports)

None open from the review (all fixed, each with a test).

---

## Tests

All pass (16 Oct 2026): `pnpm test:all` (36 suites) and `pnpm test:e2e:full` (56 browser steps, now including
Settings → WhatsApp campaigns and Bulk WhatsApp).
- If `test:auth` fails on "super admin can log in", the dev database's admin password no longer matches
  `SEED_ADMIN_PASSWORD` in `.env.local` (a local-only mismatch, not a bug).
