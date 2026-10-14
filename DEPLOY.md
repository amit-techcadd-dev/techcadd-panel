# Deploying Techcadd ERP on Coolify

Status: the app builds (`next build`, type-checked) and the production server was smoke-tested locally.
The **Dockerfile has not been built** on this machine (no Docker installed) — the first Coolify build is its first real test.

## 1. Create the application
1. Coolify → project `techcadd-panel` → **New Resource → Application → Git repository** (this repo, branch `feat/m0-m1-foundation` or `main` after merge).
2. Build pack: **Dockerfile** (root `Dockerfile`). Port: **3000**. Health check path: **/api/health**.
3. Domain: set the real one (HTTPS is automatic). Put the same URL in `APP_URL` (required: QR codes, receipts, password-reset and login e-mails).

## 2. Environment variables (Application → Environment Variables)
| Name | Value |
|---|---|
| `DATABASE_URL` | Use the **internal** URL of `techcadd-panel-postgres` from its Coolify page (host = container name, port 5432), db `techcadd_panel` — not the public IP/port. After the first run, switch it to the app's own login (§3a) |
| `DATABASE_OWNER_URL` | Set in §3a: the owner's URL (the first `DATABASE_URL`). Used only for migrations, data reset and Recycle Bin purge |
| `REDIS_URL` | Internal URL of `techcadd-panel-redis` (port 6379) |
| `AUTH_SECRET` | `openssl rand -base64 32` — **new value for production** (at least 32 characters; the panel refuses shorter ones). **Never change it later**: it also encrypts saved mail passwords and students' Aadhaar numbers |
| `CERT_SECRET` | `openssl rand -base64 32` (at least 32 characters) — signs certificates and receipt QR codes. **Never change it later** (it would invalidate every issued certificate) and back it up |
| `CRON_SECRET` | `openssl rand -base64 32` (at least 32 characters); used by the daily jobs (reminders, reconciliation). Shorter: outside job calls are refused |
| `WEBLEADS_SECRET` | `openssl rand -base64 32` (at least 24 characters). The institute websites send their form leads to `POST /api/webhooks/web-leads` with `Authorization: Bearer <this>`, from their server only. Unset = the endpoint refuses everything |
| `EMAIL_USER`, `EMAIL_PASS` | **E-mail (needed for branch logins and "forgot password").** The SMTP mailbox that sends everything; Gmail by default (`EMAIL_PASS` = a Google app password). Optional `EMAIL_HOST`, `EMAIL_PORT`, `MAIL_FROM` |
| `ALERT_EMAIL` | Optional. Gets an e-mail when a daily job fails or money does not reconcile (needs the SendGrid variables). Alerts always show on the super admin dashboard |
| `APP_URL` | **Required.** The panel's public address (`https://<your panel domain>`). Used in QR codes, login e-mails, password-reset links and receipt links. The live panel never builds these from the request's address (an attacker could make a reset link point to their own site) |
| `RUN_MIGRATIONS` | `true` (default). The container applies pending migrations on start |
| `FEE_REMINDER_CHANNEL`, `MSG91_*`, `WHATSAPP_*`, `SENDGRID_API_KEY`, `MAIL_FROM` | Optional. Leave blank until you have accounts; reminders then wait in the queue (visible under Reports) |

## 3. First run
The migration step creates every table, the `techcadd_app` database role and all row-level-security policies.
Then create the first super admin and the catalogs **once**, from a machine that can reach the database:
```
SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD='choose-a-long-one' pnpm db:seed
```
(the seed is idempotent). Sign in, change the password policy you use, then add the real branches (Settings), courses (Courses) and staff (Users & Staff).

## 3a. Give the panel its own database login (once)
By default the app signs in to the database as its owner (`postgres`), which can do anything: turn off row-level
security, read server files, run programs. Give it a login that can only act as the app:
1. Coolify → `techcadd-panel` → **Terminal**: `node scripts/create-db-login.mjs`. It creates the login `techcadd_web` and prints its URL.
2. Environment Variables: add `DATABASE_OWNER_URL` = the current `DATABASE_URL` (unchanged), then set `DATABASE_URL` = the printed URL.
3. Redeploy. Migrations, data reset and Recycle Bin purge use the owner URL; everything else the new login.

## 3b. Coolify itself
The Coolify dashboard is the key to everything (every secret, the database). Open it only over HTTPS on a domain
(Settings → Instance's Domain, e.g. `https://coolify.<your domain>`), switch on two-factor sign-in for every Coolify
user (Profile → Two-factor), and close port 8000 to the internet (server firewall: allow it from your office IP only,
or use the domain). Sign-in over plain `http://<ip>:8000` sends the password unencrypted.

## 4. Daily jobs
Application → **Scheduled Tasks** → add these two:

| Schedule | Command | What it does |
|---|---|---|
| `0 9 * * *` | `wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reminders` | Queues and sends fee reminders. Safe to repeat: a reminder is never sent twice |
| `30 1 * * *` | `wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reconcile` | Nightly money check: payments = ledger, every payment has one receipt, receipt numbers have no gaps, charges = course fees, nobody overpaid. Read-only |

Every run is recorded in the `job_runs` table. The super admin dashboard shows **System alerts** when a job failed, got stuck, has not run for 26 hours, or reconciliation found a mismatch (and e-mails `ALERT_EMAIL` if set). Application logs are one JSON object per line (`level`, `event`, ...), so Coolify's log search can filter on `"level":"error"`.

## 5. Close the public database ports (do this after step 1 works)
`techcadd-panel-postgres` publishes 5433 and `techcadd-panel-redis` publishes 6380 to the internet. Once the app talks to them over the internal Coolify network, remove those **Ports Mappings** in each database's Coolify settings, or firewall the ports to your office IP. Also stop the three unused `postgresql-database-*` containers if nothing uses them.

## 6. Backups (before real data goes in)
1. **Off the server.** A backup on the same disk dies with the server. In Coolify: **Settings → S3 Storages → Add** (Cloudflare R2, Backblaze B2, AWS S3 or any S3-compatible bucket; R2 and B2 have free tiers), then on `techcadd-panel-postgres` → **Backups** → schedule daily (`0 2 * * *`) and tick **Save to S3**. Keep at least 14 days.
2. **Prove a restore** (now, and then monthly). Copy `ops/backup-restore-check.sh` to the server and run `sh backup-restore-check.sh` as root. It restores the newest backup into a throw-away database inside the PostgreSQL container, compares row counts and the migration level with live, checks that append-only tables never hold more rows than live, then drops the copy. `RESULT: ... OK` = backups are good. To make it monthly: `crontab -e` → `0 4 1 * * sh /root/backup-restore-check.sh >> /var/log/techcadd-restore-check.log 2>&1`.
3. **Back up the secrets too**, outside the server: `CERT_SECRET` (without it no issued certificate or receipt QR can be verified), `AUTH_SECRET`, and the database password. A password manager is fine.
Uploaded registration documents live inside the database, so the database backup covers them.

## 7. Upgrade routine
Push → Coolify builds → container starts → migrations apply → health check passes → traffic switches. Migrations only ever add; rolling back code is safe. Never edit a migration that has already run.

## 8. Checks to run against any environment
`pnpm test:all` — typecheck plus every database-backed suite. All suites roll back their data, so they are safe to run against a live database (they create nothing permanent).

## 9. Working against the live database from your computer
The database and Redis are intentionally **not** reachable from the internet. To run `pnpm db:seed`, `pnpm db:migrate` or `pnpm test:all` from a laptop, either open an SSH tunnel to the server (`ssh -L 5433:<postgres-container>:5432 root@200.234.38.152`) or temporarily re-add the port mapping in Coolify and remove it afterwards. Migrations normally need no manual step: the container applies them on every start.

## 10. Importing existing records (Excel / paper)
Save each sheet as CSV using the column names in `import-templates/enquiries.csv` and `import-templates/registrations.csv` (header spelling and case do not matter; dates may be DD-MM-YYYY; amounts may be written `₹12,500`). The department, course, source and class-mode names must match the catalog, so add real courses first. Then, through the SSH tunnel in §9:
```
DATABASE_URL='postgresql://...@127.0.0.1:5433/techcadd_panel' pnpm import:legacy --branch LDH --as you@techcadd.com --enquiries enq.csv --registrations reg.csv
```
That is a **dry run**: it reports what would be created and writes every rejected row with its reason to `import-rejects-LDH.csv`. Fix those rows in the sheet and run again; add `--commit` when the report is clean. Re-running is safe: rows already imported (same `legacy_ref` / `legacy_reg_no`) are skipped. Old registration numbers are kept (searchable on the Registrations screen); money already paid becomes one opening-balance entry per student, without receipts; the next due date/amount becomes an installment.

## 11. Testing without touching production
```
pnpm dev:db          # terminal 1: private PostgreSQL 16 on 127.0.0.1:5544 (first run creates it)
pnpm db:migrate && pnpm db:seed   # once (uses .env.local, which points at the private database)
pnpm test:all        # typecheck + every database-backed suite
pnpm test:e2e:full   # builds the app, starts it on :3300, drives real Chrome through the whole journey
```
`.env.local` must point at the private database. Production values live only in Coolify (and the gitignored `deploy.env`).

## 12. Continuous integration
`.github/workflows/ci.yml` runs on every push and pull request: a fresh PostgreSQL 16 and Redis, `pnpm db:migrate`, `pnpm db:seed`, `pnpm test:all`, then `pnpm test:e2e:full` (production build + real Chrome). A red run means do not deploy that commit.

## 13. Locked out (no super admin password)
"Forgot password" needs an e-mail provider to send the link. Without one, recover from Coolify: **techcadd-panel application → Terminal** (the app container, not the server), then:
```
node scripts/admin-reset.mjs                    # lists the super admin e-mails
node scripts/admin-reset.mjs you@example.com    # prints a one-time password for that super admin
```
Sign in with it; the panel asks for your own password straight away. Every older session of that account is signed out, and the reset is recorded in the audit log. If the system has no super admin at all, the same command creates one.

## 14. Adding a branch
Settings → **Add branch**: name, city (the branch code is generated from it), full address, state, PIN code, phone, branch e-mail, and optionally a certificate code (printed in certificate numbers; defaults to the branch code). The form suggests an admin password you may change. Saving creates the branch **and** a branch admin login for the branch e-mail, then e-mails the sign-in link, username and one-time password to that address. If the e-mail cannot be sent, the details are shown on screen once instead. **Resend login** on a branch row issues a new one-time password and mails it again.
