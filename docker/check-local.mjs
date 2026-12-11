import assert from 'node:assert/strict'

const { LOCAL_URL, SUPABASE_ANON_KEY, WORKSHOP_ADMIN_EMAIL, WORKSHOP_ADMIN_PASSWORD } = process.env
assert(LOCAL_URL && SUPABASE_ANON_KEY && WORKSHOP_ADMIN_EMAIL && WORKSHOP_ADMIN_PASSWORD,
  'Zum Start dieses Checks .env.docker.local mit --env-file laden.')
const url = new URL(LOCAL_URL)
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Der Check verwendet nur eine lokale URL.')

async function request(path, { body, token = SUPABASE_ANON_KEY } = {}) {
  const response = await fetch(new URL(path, url), {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  return response
}

for (const path of ['/healthz', '/', '/admin', '/runtime-config.js']) {
  assert.equal((await request(path)).status, 200, path)
}

const p_from = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date())
const p_until = new Date(Date.parse(p_from + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10)
const dates = { p_from, p_until }

const publicSlots = await request('/rest/v1/rpc/available_workshop_slots', { body: dates })
assert.equal(publicSlots.status, 200, 'Der öffentliche Kalender ist erreichbar.')
assert(Array.isArray(await publicSlots.json()))
const publicVehicles = await request('/rest/v1/rpc/workshop_vehicles', { body: { p_manage: false } })
assert.equal(publicVehicles.status, 200, 'Die öffentlichen Fahrzeuginserate sind erreichbar.')
assert(Array.isArray(await publicVehicles.json()))
const privateVehicles = await request('/rest/v1/rpc/workshop_vehicles', { body: { p_manage: true } })
assert([401, 403].includes(privateVehicles.status), 'Der Fahrzeugbestand ist für Gäste geschützt.')
const anonymousSchedule = await request('/rest/v1/rpc/workshop_admin_schedule', { body: dates })
assert([401, 403, 404].includes(anonymousSchedule.status), 'Admin-Daten sind für Gäste gesperrt.')

const signIn = await request('/auth/v1/token?grant_type=password', {
  body: { email: WORKSHOP_ADMIN_EMAIL, password: WORKSHOP_ADMIN_PASSWORD },
})
assert.equal(signIn.status, 200, 'Das lokale Werkstattkonto kann sich anmelden.')
const { access_token: token } = await signIn.json()
assert(token, 'Die Anmeldung liefert eine Sitzung.')

try {
  const admin = await request('/rest/v1/rpc/is_workshop_admin', { token, body: {} })
  assert.equal(admin.status, 200)
  assert.equal(await admin.json(), true, 'Das Werkstattkonto ist freigeschaltet.')
  const schedule = await request('/rest/v1/rpc/workshop_admin_schedule', { token, body: dates })
  assert.equal(schedule.status, 200, 'Die Terminverwaltung ist für die Werkstatt erreichbar.')
  assert(Array.isArray((await schedule.json()).appointments))
  const inventory = await request('/rest/v1/rpc/workshop_vehicles', { token, body: { p_manage: true } })
  assert.equal(inventory.status, 200, 'Das Werkstattkonto kann den Fahrzeugbestand laden.')
  assert(Array.isArray(await inventory.json()))
} finally {
  await request('/auth/v1/logout?scope=local', { token, body: {} })
}

console.log('Webseite, Kalender, Fahrzeuginserate und geschützte Werkstattverwaltung sind erreichbar.')
