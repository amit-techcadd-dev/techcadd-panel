// The shared cache (lib/cache.ts): kept across reads, emptied by any transaction that wrote once it commits, never
// keeps a load that a write overtook. Commits for real (one lookup row), and removes it again at the end.
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../lib/db/client'
import { lookups } from '../lib/db/schema'
import { withSystem } from '../lib/db/withTenant'
import { cached, dropCache } from '../lib/cache'
import { cachedCatalogs } from '../modules/catalog/service'

let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' - ' + x : ''}`); if (!ok) failed++ }
const VALUE = `Cache test ${Date.now()}`
const sources = () => withSystem(async (tx) => (await cachedCatalogs(tx)).sources.map((s) => s.value))

async function main() {
  try {
    dropCache()
    let loads = 0
    const load = async () => ++loads
    await cached('t', load); await cached('t', load)
    check('a second read is served from the cache', loads === 1)
    await Promise.all([cached('u', load), cached('u', load)])
    check('callers at the same moment share one load', loads === 2)

    await withSystem((tx) => tx.select().from(lookups).limit(1))
    await cached('t', load)
    check('a read-only transaction keeps the cache', loads === 2)

    const before = await sources()
    await withSystem((tx) => tx.insert(lookups).values({ kind: 'enquiry_source', value: VALUE, sortOrder: 999 }))
    await cached('t', load)
    check('a committed write empties the cache', loads === 3)
    check('a new list entry shows at once', !before.includes(VALUE) && (await sources()).includes(VALUE))

    await withSystem(async (tx) => { await tx.update(lookups).set({ value: `${VALUE} x` }).where(eq(lookups.value, VALUE)); throw new Error('undo') }).catch(() => {})
    check('a rolled-back write changes nothing', (await sources()).includes(VALUE))

    let release!: () => void
    const slow = cached('slow', () => new Promise<number>((r) => { release = () => r(1) }))
    dropCache() // a write commits while the load is still running
    release(); await slow
    let again = 0
    await cached('slow', async () => ++again)
    check('a load overtaken by a write is not kept', again === 1)

    await cached('bad', () => Promise.reject(new Error('db down'))).catch(() => {})
    check('a failed load is not kept', (await cached('bad', async () => 'ok')) === 'ok')
  } finally {
    await db.delete(lookups).where(sql`${lookups.value} like 'Cache test %'`) // the app's login may not delete list entries
    dropCache()
    await pool.end()
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall passed')
  process.exit(failed ? 1 : 0)
}
main()
