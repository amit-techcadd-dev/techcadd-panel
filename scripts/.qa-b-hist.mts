import { browser, login, USERS, openFees, tab } from './.qa-b-lib.mts'
const b = await browser()
const { page } = await login(b, USERS[(process.argv[3] ?? 'cou') as 'cou'])
await openFees(page, process.argv[2])
await tab(page, 'Receipts and history')
const x = await page.locator('main').innerText(); const i = x.indexOf(process.argv[4] ?? 'Fee update requests'); console.log(x.slice(i, i + Number(process.argv[5] ?? 700)))
await b.close()
