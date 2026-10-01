// Login flow against the real DB: good password, bad password, session round-trip, rate limit.
import { readSession, signSession } from '../lib/auth/session'
import { pool } from '../lib/db/client'
import { clearLimit, redis } from '../lib/redis'
import { login } from '../modules/auth/login'

let failed = 0
const check = (n: string, ok: boolean, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`); if (!ok) failed++ }

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL!, pw = process.env.SEED_ADMIN_PASSWORD!
  const ip = 'auth-test-' + Date.now()
  const good = await login(email, pw, ip)
  check('super admin can log in', good.ok && good.session.role === 'super_admin')
  if (good.ok) {
    const back = await readSession(await signSession(good.session))
    check('session token round-trips', back?.userId === good.session.userId && back.branchId === null)
    check('tampered token is rejected', (await readSession((await signSession(good.session)) + 'x')) === null)
  }
  check('wrong password rejected with generic error', JSON.stringify(await login(email, 'wrong', ip + 'a')) === JSON.stringify({ ok: false, error: 'Invalid email or password' }))
  check('unknown user rejected identically', JSON.stringify(await login('nobody@x.test', 'x', ip + 'b')) === JSON.stringify({ ok: false, error: 'Invalid email or password' }))
  let last: any
  for (let i = 0; i < 7; i++) last = await login(email, 'bad', ip + 'c')
  check('brute force is rate limited', !last.ok && /Too many/.test(last.error))
  await clearLimit(`login:${email.toLowerCase()}:${ip}c`) // tolerates Redis being down, like the app
  redis.disconnect(); await pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) }).finally(() => { process.exitCode = failed ? 1 : 0 })
