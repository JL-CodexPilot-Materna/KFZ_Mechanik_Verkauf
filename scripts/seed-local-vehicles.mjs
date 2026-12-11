import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const { LOCAL_URL, SUPABASE_ANON_KEY, WORKSHOP_ADMIN_EMAIL, WORKSHOP_ADMIN_PASSWORD } = process.env
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(LOCAL_URL).hostname), 'Bitte die lokale Werkstatt auswählen.')
const client = createClient(LOCAL_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const directory = new URL('../demo/vehicles/', import.meta.url)
const vehicles = JSON.parse(await readFile(new URL('catalog.json', directory), 'utf8'))
const { error: authError } = await client.auth.signInWithPassword({ email: WORKSHOP_ADMIN_EMAIL, password: WORKSHOP_ADMIN_PASSWORD })
if (authError) throw authError

let added = 0
try {
  for (const vehicle of vehicles) {
    const readImage = (suffix) => readFile(new URL(vehicle.image + suffix + '.jpg', directory), 'base64')
    const [photo, cover] = await Promise.all([readImage(''), readImage('-cover')])
    const { error } = await client.rpc('save_workshop_vehicle', {
      p_id: vehicle.id, p_revision: 0, p_title: vehicle.title, p_price: vehicle.price,
      p_first_registration: vehicle.first_registration ?? null, p_mileage: vehicle.mileage ?? null,
      p_power_kw: vehicle.power_kw ?? null, p_fuel: vehicle.fuel ?? null, p_transmission: vehicle.transmission ?? null,
      p_description: vehicle.description + '\n\nTestinserat mit generiertem Beispielbild.',
      p_published: true, p_cover: cover, p_photos: [photo],
    })
    // The creation RPC also detects IDs of archived listings. Preserve any admin edits or removals.
    if (error?.code === '22023' && error.message.startsWith('Dieses Inserat existiert bereits.')) continue
    if (error) throw new Error(vehicle.title + ' – ' + error.message)
    added++
  }
  console.log(added + ' neue Testinserate angelegt. ' + (vehicles.length - added) + ' bereits angelegt.')
} finally {
  await client.auth.signOut({ scope: 'local' })
}
