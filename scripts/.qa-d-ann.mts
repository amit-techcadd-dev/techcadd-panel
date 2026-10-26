import { launch, login, BM, BASE, SHOTS, shot, bodyText, dump, sleep } from './.qa-d-lib.mts'
import { readFileSync } from 'fs'
const S = JSON.parse(readFileSync(`${SHOTS}/student.json`, 'utf8'))
const RUN = Date.now().toString().slice(-4)
const b = await launch()
const { page } = await login(b, BM.email, BM.pw)
const m = page.locator('.modal-card')
const open = async () => { await page.goto(`${BASE}/announcements`, { waitUntil: 'networkidle' }); await page.getByRole('button', { name: /New announcement|Post/ }).first().click(); await sleep(400) }
const post = async (title: string, body: string, ends = '') => {
  await open(); await m.locator('input[name=title]').fill(title); await m.locator('textarea[name=body]').fill(body); if (ends) await m.locator('input[name=endsOn]').fill(ends)
  await m.getByRole('button', { name: 'Post announcement' }).dblclick(); await sleep(2000)
  const r = await m.isVisible() ? 'modal: ' + (await m.innerText()).replace(/\s+/g, ' ').slice(-200) : 'posted: ' + (await page.locator('.toast').allInnerTexts()).join('|')
  if (await m.isVisible()) await m.getByRole('button', { name: 'Cancel' }).click()
  return r
}
console.log('blank title ->', await post('    ', '   '))
const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10)
console.log('ends yesterday ->', await post(`QA-D past ${RUN}`, 'Should this be allowed?', yest))
console.log('normal ->', await post(`QA-D Holiday ${RUN}`, 'Line one\nLine two <script>alert(1)</script>'))
await page.goto(`${BASE}/announcements`, { waitUntil: 'networkidle' })
console.log('count of my QA-D Holiday', await page.locator('article', { hasText: `QA-D Holiday ${RUN}` }).count(), 'past one shown as:', (await page.locator('article', { hasText: `QA-D past ${RUN}` }).innerText().catch(() => 'n/a')).replace(/\s+/g, ' ').slice(0, 150))
// student sees?
const c2 = await b.newContext({ viewport: { width: 390, height: 844 } }); const st = await c2.newPage()
await st.goto(BASE + '/login'); await st.getByLabel('Email').fill(S.email); await st.locator('input[name=password]').fill(S.pw); await st.getByRole('button', { name: 'Sign in' }).click(); await st.waitForURL((u) => !u.pathname.includes('login')); await sleep(1500)
const t = await bodyText(st)
console.log('student home has holiday?', t.includes(`QA-D Holiday ${RUN}`), 'has past?', t.includes(`QA-D past ${RUN}`), /Notice board.{0,200}/.exec(t)?.[0])
// delete mine
for (const title of [`QA-D Holiday ${RUN}`, `QA-D past ${RUN}`]) {
  const art = page.locator('article', { hasText: title }); if (!(await art.count())) continue
  await art.getByRole('button', { name: /Delete/ }).click(); await m.getByRole('button', { name: 'Delete' }).click(); await sleep(1500)
  console.log('deleted', title, (await page.locator('.toast').allInnerTexts()).join('|'))
}
await b.close(); dump()
