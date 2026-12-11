import { createHmac, randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'

const file = new URL('../.env.docker.local', import.meta.url)
const secret = () => randomBytes(32).toString('hex')
const jwtSecret = secret()
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const issuedAt = Math.floor(Date.now() / 1000)
const payload = [
  encode({ alg: 'HS256', typ: 'JWT' }),
  encode({ iss: 'supabase', role: 'anon', iat: issuedAt, exp: issuedAt + 5 * 365 * 86400 }),
].join('.')
const signature = createHmac('sha256', jwtSecret).update(payload).digest('base64url')

const configuration = [
  'LOCAL_PORT=8080',
  'LOCAL_URL=http://localhost:8080',
  'POSTGRES_PASSWORD=' + secret(),
  'AUTH_DB_PASSWORD=' + secret(),
  'REST_DB_PASSWORD=' + secret(),
  'JWT_SECRET=' + jwtSecret,
  'SUPABASE_ANON_KEY=' + payload + '.' + signature,
  'WORKSHOP_ADMIN_EMAIL=werkstatt@example.test',
  'WORKSHOP_ADMIN_PASSWORD=' + randomBytes(18).toString('base64url'),
].join('\n')

try {
  await writeFile(file, configuration + '\n', { flag: 'wx', mode: 0o600 })
  console.log('Lokale Einstellungen in .env.docker.local erstellt.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.log('Die lokalen Einstellungen in .env.docker.local sind bereits vorhanden.')
}
