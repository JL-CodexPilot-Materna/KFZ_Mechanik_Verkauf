import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('Cloud-Konfiguration validiert Host und Datum und ersetzt Secret-Dateien sicher', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'kfz-deploy-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const input = join(dir, 'test.env')
  const secretFile = join(dir, 'secret.json')
  const jwtSecret = randomBytes(32).toString('hex')
  const year = new Date().getUTCFullYear() + 2
  const template = await readFile(new URL('../deploy/.env.example', import.meta.url), 'utf8')
  const valid = template.replaceAll('.invalid', '.test').replaceAll('CHANGE_ME', jwtSecret)
    .replace(/^ANON_KEY_VALID_UNTIL=.*$/m, 'ANON_KEY_VALID_UNTIL=' + year + '-03-01')
  const prepare = () => execFileSync(process.execPath, [
    fileURLToPath(new URL('../deploy/prepare.mjs', import.meta.url)), input, dir,
  ], { stdio: 'pipe' })

  await writeFile(input, valid.replace('werkstatt.example.test', 'werkstatt..example.test'))
  assert.throws(prepare, /PUBLIC_HOST/)
  await writeFile(input, valid.replace(year + '-03-01', year + '-02-31'))
  assert.throws(prepare, /ANON_KEY_VALID_UNTIL/)
  await writeFile(input, valid)
  await writeFile(secretFile, '{}')
  if (process.platform !== 'win32') await chmod(secretFile, 0o644)
  prepare()
  if (process.platform !== 'win32') assert.equal((await stat(secretFile)).mode & 0o777, 0o600)
  const { stringData } = JSON.parse(await readFile(secretFile, 'utf8'))
  const [header, claims, signature] = stringData.SUPABASE_ANON_KEY.split('.')
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), {
    role: 'anon', iss: 'supabase', exp: Date.UTC(year, 2, 1) / 1000,
  })
  assert.equal(signature, createHmac('sha256', jwtSecret).update(header + '.' + claims).digest('base64url'))
})
