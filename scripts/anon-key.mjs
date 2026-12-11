import { createHmac } from 'node:crypto'

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function createAnonKey(secret, expiresAt, issuedAt) {
  const header = encode({ alg: 'HS256', typ: 'JWT' })
  const claims = encode({ iss: 'supabase', role: 'anon', iat: issuedAt, exp: expiresAt })
  const payload = header + '.' + claims
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return payload + '.' + signature
}
