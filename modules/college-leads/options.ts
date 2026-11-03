import 'server-only'
import { sql } from 'drizzle-orm'
import { withTenant, type Actor } from '@/lib/db/withTenant'

/** The colleges an event can be for (nothing when this person may not see them). */
export const collegeOptions = (actor: Actor) => withTenant(actor, async (tx) =>
  (await tx.execute<{ id: string; name: string; site_host: string | null }>(sql`select id, name, site_host from colleges where status <> 'blocked' order by lower(name) limit 3000`)).rows.map((c) => ({ id: c.id, name: c.name, siteHost: c.site_host })))
