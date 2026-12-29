import { readFileSync, writeFileSync } from 'node:fs'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
const worker = config.crons.find(({ path }) => path === '/api/cron/worker')
if (!worker) throw new Error('Worker schedule missing from vercel.json.')
worker.schedule = '* * * * *'
export default config

if (import.meta.main) {
  writeFileSync(new URL('../vercel.minute.json', import.meta.url), JSON.stringify(config, null, 2) + '\n')
}
