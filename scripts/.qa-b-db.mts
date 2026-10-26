import pg from 'pg'
import { readFileSync } from 'fs'
const url = readFileSync('.env.local','utf8').match(/^DATABASE_URL=(.*)$/m)![1].trim().replace(/^"|"$/g,'')
const c = new pg.Client({ connectionString: url }); await c.connect()
const q = process.argv[2]
const r = await c.query(q)
console.log(JSON.stringify(r.rows, null, 0).slice(0, 6000))
await c.end()
