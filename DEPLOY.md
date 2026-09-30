# Deploying Techcadd ERP on Coolify

Status: the app builds (`next build`, type-checked) and the production server was smoke-tested locally.
The **Dockerfile has not been built** on this machine (no Docker installed) — the first Coolify build is its first real test.

## 1. Create the application
1. Coolify → project `techcadd-panel` → **New Resource → Application → Git repository** (this repo, branch `feat/m0-m1-foundation` or `main` after merge).
2. Build pack: **Dockerfile** (root `Dockerfile`). Port: **3000**. Health check path: **/api/health**.
3. Domain: set the real one (HTTPS is automatic). Put the same URL in `APP_URL` (used inside QR codes).

## 2. Environment variables (Application → Environment Variables)
| Name | Value |
|---|---|
| `DATABASE_URL` | Use the **internal** URL of `techcadd-panel-postgres` from its Coolify page (host = container name, port 5432), db `techcadd_panel` — not the public IP/port |
| `REDIS_URL` | Internal URL of `techcadd-panel-redis` (port 6379) |
| `AUTH_SECRET` | `openssl rand -base64 32` — **new value for production** |
| `CERT_SECRET` | `openssl rand -base64 32` — signs certificates and receipt QR codes. **Never change it later** (it would invalidate every issued certificate) and back it up |
| `CRON_SECRET` | random string; used by the daily reminders job |
| `APP_URL` | `https://erc.techcadd.com` |
| `RUN_MIGRATIONS` | `true` (default). The container applies pending migrations on start |
| `FEE_REMINDER_CHANNEL`, `MSG91_*`, `WHATSAPP_*`, `SENDGRID_API_KEY`, `MAIL_FROM` | Optional. Leave blank until you have accounts; reminders then wait in the queue (visible under Reports) |

## 3. First run
The migration step creates every table, the `techcadd_app` database role and all row-level-security policies.
Then create the first super admin and the catalogs **once**, from a machine that can reach the database:
```
SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD='choose-a-long-one' pnpm db:seed
```
(the seed is idempotent). Sign in, change the password policy you use, then add the real branches (Settings), courses (Courses) and staff (Users & Staff).

## 4. Daily reminders
Application → **Scheduled Tasks** → add, once a day (e.g. `0 9 * * *`), command:
```
wget -qO- --header="Authorization: Bearer $CRON_SECRET" --post-data='' http://127.0.0.1:3000/api/jobs/reminders
```
It is safe to run more than once a day; a reminder is never sent twice.

## 5. Close the public database ports (do this after step 1 works)
`techcadd-panel-postgres` publishes 5433 and `techcadd-panel-redis` publishes 6380 to the internet. Once the app talks to them over the internal Coolify network, remove those **Ports Mappings** in each database's Coolify settings, or firewall the ports to your office IP. Also stop the three unused `postgresql-database-*` containers if nothing uses them.

## 6. Backups (before real data goes in)
Database → **Backups** → schedule daily, with S3-compatible storage if available. Then **prove a restore**: restore the latest backup into a scratch database and run `pnpm test:all` against it. A backup you have never restored is not a backup.

## 7. Upgrade routine
Push → Coolify builds → container starts → migrations apply → health check passes → traffic switches. Migrations only ever add; rolling back code is safe. Never edit a migration that has already run.

## 8. Checks to run against any environment
`pnpm test:all` — typecheck plus every database-backed suite. All suites roll back their data, so they are safe to run against a live database (they create nothing permanent).

## 9. Working against the live database from your computer
The database and Redis are intentionally **not** reachable from the internet. To run `pnpm db:seed`, `pnpm db:migrate` or `pnpm test:all` from a laptop, either open an SSH tunnel to the server (`ssh -L 5433:<postgres-container>:5432 root@200.234.38.152`) or temporarily re-add the port mapping in Coolify and remove it afterwards. Migrations normally need no manual step: the container applies them on every start.

## 10. Testing without touching production
```
pnpm dev:db          # terminal 1: private PostgreSQL 16 on 127.0.0.1:5544 (first run creates it)
pnpm db:migrate && pnpm db:seed   # once (uses .env.local, which points at the private database)
pnpm test:all        # typecheck + 186 database checks
pnpm test:e2e:full   # builds the app, starts it on :3300, drives real Chrome through the whole journey
```
`.env.local` must point at the private database. Production values live only in Coolify (and the gitignored `deploy.env`).
