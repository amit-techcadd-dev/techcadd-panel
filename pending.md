# pending.md — what still needs fixing

Only the open security issues and the important bugs. Everything already fixed, and the feature wish-list, has been
removed (it is in the git history if needed). Mark an item done (or delete it) when it is fixed.

Legend: 🔒 security · 🐞 bug · ⚠️ must have before going live

---

## ⚠️ Before going live

1. **No database backup.** Nothing runs `pg_dump`. Set up a daily backup to off-site storage and test a restore.

---

## 🔒 Security

No open security issue from the review (all fixed; `pnpm test:security` checks them).

---

## 🐞 Important bugs (money and reports)

None open from the review (all fixed, each with a test).

---

## Tests that still fail

- None in the code. `test:auth` fails only on a machine whose dev database admin password no longer matches `SEED_ADMIN_PASSWORD` in `.env.local`.
