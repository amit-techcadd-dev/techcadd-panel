import { browser, login, USERS, openFees, mainText } from './.qa-b-lib.mts'
const b = await browser()
const { page } = await login(b, USERS[(process.argv[3] ?? 'acc') as 'acc'])
await openFees(page, process.argv[2])
const t = await mainText(page); console.log(t.slice(0, Number(process.argv[4] ?? 0) || t.indexOf('Overview')))
await b.close()
