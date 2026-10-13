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

- `test:lists` (3 checks on deleting leads), `test:rbac` (a branch head promoting a login made by head office),
  `test:branches` (expects the 7 seeded branches): decide whether the code or the test is right, and fix one of them.
- `test:auth` fails only on this machine: the dev database's admin password no longer matches `SEED_ADMIN_PASSWORD` in `.env.local`.
