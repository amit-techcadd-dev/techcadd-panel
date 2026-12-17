// The two conditions nearly every report query has, written so the database can use its (branch, time) indexes:
// a column is compared with a value, never wrapped in a function or an "or".
import { sql, type SQL } from 'drizzle-orm'

/** The rows of one branch, or (null) of every active branch: a closed or test branch drops out of the totals. */
export const inBranch = (branchId: string | null, col: SQL = sql`branch_id`) =>
  branchId ? sql`${col} = ${branchId}::uuid` : sql`${col} in (select id from branches where is_active)`

/** A moment (timestamptz) on the India days `from` to `to`, both included. */
export const onDays = (col: SQL, from: string, to: string) =>
  sql`(${col} >= (${from}::date)::timestamp at time zone 'Asia/Kolkata' and ${col} < (${to}::date + 1)::timestamp at time zone 'Asia/Kolkata')`
