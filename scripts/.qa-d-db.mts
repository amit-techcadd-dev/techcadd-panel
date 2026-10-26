import pg from 'pg'
import { ENV } from './.qa-d-lib.mts'
const c = new pg.Client({ connectionString: ENV.DATABASE_URL }); await c.connect()
const q = process.argv[2]
const r = await c.query(q); console.log(JSON.stringify(r.rows).slice(0, 2000)); await c.end()
