import { withTenant } from '@/lib/db/withTenant'
import { moneyCheck } from '@/modules/ops/money-check'
import { plain, staffRoute } from '@/modules/portal/staff-app-api'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// Staff app → Money Check (as app/(panel)/money-check, head office): the nightly reconciliation run again now on every
// branch, so each mismatch shows where it is (branch, student and registration id, receipt, amount in paise, day, what
// the check found), with the last scheduled run next to it. Read-only: nothing here changes any money.
// The app opens a mismatch's student on its own Fees or Registration screen (each checks its own page).
export const GET = staffRoute('Money Check', async ({ ctx: { actor } }) => plain(await withTenant(actor, (tx) => moneyCheck(tx, actor))))
