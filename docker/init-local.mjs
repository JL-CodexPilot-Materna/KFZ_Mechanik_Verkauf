import { randomBytes } from 'node:crypto'
import { createAnonKey } from '../scripts/anon-key.mjs'
import { writeFile } from 'node:fs/promises'

const e2e = process.argv.includes('--e2e')
const filename = e2e ? '.env.e2e.local' : '.env.docker.local'
const port = e2e ? 18081 : 8080
const file = new URL('../' + filename, import.meta.url)
const secret = () => randomBytes(32).toString('hex')
const jwtSecret = secret()
const issuedAt = Math.floor(Date.now() / 1000)
const expiresAt = issuedAt + 5 * 365 * 86400

const configuration = [
  'LOCAL_PORT=' + port,
  'LOCAL_URL=http://localhost:' + port,
  'POSTGRES_PASSWORD=' + secret(),
  'AUTH_DB_PASSWORD=' + secret(),
  'REST_DB_PASSWORD=' + secret(),
  'JWT_SECRET=' + jwtSecret,
  'SUPABASE_ANON_KEY=' + createAnonKey(jwtSecret, expiresAt, issuedAt),
  'WORKSHOP_ADMIN_EMAIL=werkstatt@example.test',
  'WORKSHOP_ADMIN_PASSWORD=' + randomBytes(18).toString('base64url'),
].join('\n')

try {
  await writeFile(file, configuration + '\n', { flag: 'wx', mode: 0o600 })
  console.log('Lokale Einstellungen in ' + filename + ' erstellt.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.log('Die lokalen Einstellungen in ' + filename + ' sind bereits vorhanden.')
}
