import pg from 'pg'
const c = new pg.Client({ connectionString: 'postgres://' + (process.env.DATABASE_URL ?? '').split('://')[1] }); await c.connect()
const q = process.argv[2]
const r = await c.query(q); console.table(r.rows); await c.end()
