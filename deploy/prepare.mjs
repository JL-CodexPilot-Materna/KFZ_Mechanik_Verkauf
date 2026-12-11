import { createAnonKey } from '../scripts/anon-key.mjs'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { parseEnv } from 'node:util'
import { fileURLToPath } from 'node:url'

const directory = fileURLToPath(new URL('.', import.meta.url))
const input = resolve(process.argv[2] ?? join(directory, '.env'))
const output = resolve(process.argv[3] ?? join(directory, 'generated'))
const config = parseEnv(await readFile(input, 'utf8'))
function required(key) {
  const value = config[key]
  if (!value || value.includes('CHANGE_ME') || value.includes('.invalid')) {
    throw new Error('Bitte ' + key + ' in der Cloud-.env setzen.')
  }
  return value
}
function credential(key, minimum) {
  const value = required(key)
  if (value.length < minimum) throw new Error(key + ' ist zu kurz (Minimum ' + minimum + ' Zeichen).')
  return value
}

const host = required('PUBLIC_HOST')
const dnsLabel = /^[a-z0-9](?:[-a-z0-9]{0,61}[a-z0-9])?$/
const labels = host.split('.')
if (host.length > 253 || labels.length < 2 || !labels.every((label) => dnsLabel.test(label))) {
  throw new Error('PUBLIC_HOST muss ein DNS-Name sein.')
}
const namespace = required('NAMESPACE')
if (!dnsLabel.test(namespace)) throw new Error('Ungültiger NAMESPACE.')
const values = {
  host,
  images: { db: required('DB_IMAGE'), migrate: required('MIGRATE_IMAGE'), web: required('WEB_IMAGE') },
  imagePullSecret: config.IMAGE_PULL_SECRET || '',
  storageClass: config.STORAGE_CLASS || '',
  storageSize: required('STORAGE_SIZE'),
  ingressClass: config.INGRESS_CLASS || '',
  tlsSecret: required('TLS_SECRET'),
  ingressAnnotations: JSON.parse(config.INGRESS_ANNOTATIONS || '{}'),
  secretName: 'kfz-runtime',
}
if (!values.ingressAnnotations || Array.isArray(values.ingressAnnotations) || typeof values.ingressAnnotations !== 'object'
  || Object.values(values.ingressAnnotations).some((value) => typeof value !== 'string')) {
  throw new Error('INGRESS_ANNOTATIONS muss ein JSON-Objekt mit Zeichenketten sein.')
}
const postgres = credential('POSTGRES_PASSWORD', 16)
const auth = credential('AUTH_DB_PASSWORD', 16)
const rest = credential('REST_DB_PASSWORD', 16)
const jwt = credential('JWT_SECRET', 32)
const expiryDay = required('ANON_KEY_VALID_UNTIL')
const expiry = new Date(expiryDay + 'T00:00:00Z')
if (!Number.isFinite(expiry.getTime()) || expiry.toISOString().slice(0, 10) !== expiryDay || expiry.getTime() <= Date.now()) {
  throw new Error('ANON_KEY_VALID_UNTIL muss ein gültiges zukünftiges Datum im Format JJJJ-MM-TT sein.')
}
const secret = {
  apiVersion: 'v1', kind: 'Secret', metadata: { name: values.secretName, namespace }, type: 'Opaque',
  stringData: {
    POSTGRES_PASSWORD: postgres, PGPASSWORD: postgres, KFZ_AUTH_DB_PASSWORD: auth, KFZ_REST_DB_PASSWORD: rest,
    GOTRUE_DB_DATABASE_URL: 'postgres://supabase_auth_admin:' + encodeURIComponent(auth) + '@db:5432/postgres',
    PGRST_DB_URI: 'postgres://authenticator:' + encodeURIComponent(rest) + '@db:5432/postgres',
    GOTRUE_JWT_SECRET: jwt, PGRST_JWT_SECRET: jwt, JWT_SECRET: jwt, SUPABASE_ANON_KEY: createAnonKey(jwt, expiry.getTime() / 1000),
    WORKSHOP_ADMIN_EMAIL: required('WORKSHOP_ADMIN_EMAIL'), WORKSHOP_ADMIN_PASSWORD: credential('WORKSHOP_ADMIN_PASSWORD', 16),
  },
}
await mkdir(output, { recursive: true, mode: 0o700 })
for (const [file, content] of [['secret.json', secret], ['values.json', values]]) {
  // A fresh file enforces the creation mode even when replacing an older, more permissive file.
  const temporary = join(output, '.' + file + '.' + randomUUID())
  try {
    await writeFile(temporary, JSON.stringify(content, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    await rename(temporary, join(output, file))
  } finally {
    await rm(temporary, { force: true })
  }
}
console.log('Cloud-Dateien lokal erzeugt. Ziel-Namespace: ' + namespace)
