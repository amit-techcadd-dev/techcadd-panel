# pending.md — what still needs fixing

Only the open security issues and the important bugs. Everything already fixed, and the feature wish-list, has been
removed (it is in the git history if needed). Mark an item done (or delete it) when it is fixed.

Legend: 🔒 security · 🐞 bug · ⚠️ must have before going live

---

## ⚠️ Before going live

1. **Turn on the database backup on the server (a few clicks in Coolify; the app cannot do it).** Steps in `DEPLOY.md` §6:
   Coolify → Settings → S3 Storages → add a bucket (Cloudflare R2 / Backblaze B2 have free tiers) → on `techcadd-panel-postgres` →
   Backups → daily `0 2 * * *`, tick "Save to S3", keep 14 days. Then run `ops/backup-restore-check.sh` once on the server
   to prove a restore works (and monthly from cron).
2. **Bring over the old system's data (per branch)** — see the next section.

## Old system import (to do, per branch)

1. Branches → the branch → **Registration numbers**: set the format, e.g. `TCD/4002/{n}` (Hoshiarpur), `TCD/4001/{n}` (Jalandhar).
2. phpMyAdmin → `hsp_registration` (or `jal_registration` …) → Export → CSV, tick "Put columns names in the first row". Same for `fee`.
3. Dry run: `pnpm import:legacy --branch <CODE> --as <head office e-mail> --old-registrations hsp_registration.csv --old-fees fee.csv`
   — read the report (rows refused and why, numbers used twice, old "paid" not matching the payments). For course types with
   no department here (Spoken English, IELTS …), add them to a `map.csv` (`course_type,department`) and pass `--map map.csv`.
4. The same with `--commit`. It can be run again later (while the old system is still used): only new rows are added.
   Old centre codes: 4001 Jalandhar, 4002 Hoshiarpur, 4003 Maqsudan, 4004 Kot Fatuhi, 4005 Jalandhar (2nd), 4006 Phagwara,
   4007 gangatech, 4008 Ludhiana, 4009 Mohali.

---

## 🔒 Security

No open security issue from the review (all fixed; `pnpm test:security` checks them).

---

## 🐞 Important bugs (money and reports)

None open from the review (all fixed, each with a test).

---

## Tests that still fail

- None in the code. `test:auth` fails only on a machine whose dev database admin password no longer matches `SEED_ADMIN_PASSWORD` in `.env.local`.
