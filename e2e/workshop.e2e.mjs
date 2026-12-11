import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { berlinDay, dayLabel, shiftDay, weekStart } from '../src/calendar/dates.ts'
import { workshop } from '../src/workshop.ts'

const { LOCAL_URL, SUPABASE_ANON_KEY, WORKSHOP_ADMIN_EMAIL, WORKSHOP_ADMIN_PASSWORD } = process.env
assert.equal(LOCAL_URL, 'http://localhost:18081', 'Für diese Tests den separaten kfz-e2e-Stack verwenden.')
const photo = fileURLToPath(new URL('../src/assets/werkstatt.png', import.meta.url))
let browser
let adminToken

async function request(path, body, token = SUPABASE_ANON_KEY) {
  const response = await fetch(new URL(path, LOCAL_URL), {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  assert.ok(response.ok, path + ' HTTP ' + response.status)
  const data = await response.text()
  return data ? JSON.parse(data) : null
}

const adminRpc = (name, args) => request('/rest/v1/rpc/' + name, args, adminToken)

before(async () => {
  const session = await request('/auth/v1/token?grant_type=password', {
    email: WORKSHOP_ADMIN_EMAIL, password: WORKSHOP_ADMIN_PASSWORD,
  })
  adminToken = session.access_token
  browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || undefined })
})
after(async () => {
  await browser?.close()
  if (adminToken) await request('/auth/v1/logout?scope=local', {}, adminToken)
})

async function newPage(t, options = {}) {
  const context = await browser.newContext({ baseURL: LOCAL_URL, locale: 'de-DE', timezoneId: 'Europe/Berlin', ...options })
  t.after(() => context.close())
  return context.newPage()
}

async function checkAdminLoginNavigation(page, sourceUrl) {
  for (const width of [320, 390, 851, 1280]) {
    const height = 800
    await page.setViewportSize({ width, height })
    await page.goto(sourceUrl)
    const login = page.getByRole('navigation', { name: 'Hauptnavigation' })
      .getByRole('link', { name: 'Admin-Login', exact: true })
    await login.waitFor({ state: 'visible' })
    // Check before clicking because Playwright can scroll an off-screen link into view.
    const box = await login.boundingBox()
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height,
      'Admin-Login muss bei ' + width + ' px ohne Scrollen sichtbar sein (' + sourceUrl + ').')
    await login.click()
    await page.waitForURL(new URL('/admin', LOCAL_URL).href)
    await page.getByLabel('E-Mail-Adresse', { exact: true }).waitFor()
    await page.getByLabel('Passwort', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Anmelden', exact: true }).waitFor()
  }
}

test('Admin-Login in der Hauptnavigation öffnet auf Desktop und Mobilgeräten das Anmeldeformular', async (t) => {
  await checkAdminLoginNavigation(await newPage(t), '/')
})

async function checkOverviewGallery(page, title) {
  const gallery = page.getByRole('group', { name: 'Fotos von ' + title })
  const next = gallery.getByRole('button', { name: 'Nächstes Foto' })
  const previous = gallery.getByRole('button', { name: 'Vorheriges Foto' })
  const picture = (number) => gallery.getByRole('img', { name: title + ', Foto ' + number + ' von 3' })
  const url = page.url()
  await picture(1).waitFor()
  await page.getByRole('heading', { name: title, exact: true }).hover()
  const opacity = (button) => button.evaluate((element) => getComputedStyle(element).opacity)
  assert.equal(await opacity(next), '0')
  await picture(1).hover()
  assert.equal(await opacity(previous), '1')
  await next.click()
  await picture(2).waitFor()
  const second = await picture(2).getAttribute('src')
  await next.click()
  await picture(3).waitFor()
  assert.notEqual(await picture(3).getAttribute('src'), second)
  await next.click()
  await picture(1).waitFor()
  assert.notEqual(await picture(1).getAttribute('src'), second)
  await previous.click()
  await picture(3).waitFor()
  await page.getByRole('heading', { name: title, exact: true }).hover()
  assert.equal(await opacity(previous), '0')
  await gallery.getByRole('link').focus()
  await page.keyboard.press('Tab')
  assert.ok(await previous.evaluate((element) => element === document.activeElement))
  assert.equal(await opacity(previous), '1')
  await page.keyboard.press('Enter')
  await picture(2).waitFor()
  assert.equal(page.url(), url)
}

async function checkTouchGallery(t, title) {
  const page = await newPage(t, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  await page.goto('/#fahrzeuge')
  const first = page.getByRole('img', { name: title + ', Foto 1 von 3' })
  await first.scrollIntoViewIfNeeded()
  const box = await first.boundingBox()
  const x = box.x + box.width * 0.8
  const y = box.y + box.height / 2
  const input = await page.context().newCDPSession(page)
  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 80, y }] })
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.getByRole('img', { name: title + ', Foto 2 von 3' }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/')
}

function bookingWindow(t, start) {
  const day = shiftDay(berlinDay(), 1)
  const schedule = () => adminRpc('workshop_admin_schedule', { p_from: day, p_until: shiftDay(day, 1) })
  const email = randomUUID() + '@example.test'
  t.after(async () => {
    for (const appointment of (await schedule()).appointments.filter((a) => a.email === email)) {
      await adminRpc('remove_workshop_schedule_entry', { p_type: 'appointment', p_id: appointment.id })
    }
  })
  return { day, start, email, appointments: async () => (await schedule()).appointments }
}

async function selectBookingDay(page, day) {
  if (weekStart(day) !== weekStart(berlinDay())) await page.getByRole('button', { name: 'Nächste Woche' }).click()
  await page.getByRole('button', { name: dayLabel(day, true), exact: true }).click()
}

async function fillBooking(page, slot, name) {
  await selectBookingDay(page, slot.day)
  await page.getByRole('button', { name: slot.start + ' Uhr', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('E-Mail-Adresse').fill(slot.email)
  await page.getByLabel('Telefonnummer').fill('03012345678')
}

test('Zwei Gäste buchen gleichzeitig denselben Termin zur Fahrzeugvorführung', async (t) => {
  const slot = bookingWindow(t, '10:00')
  const pages = await Promise.all([newPage(t), newPage(t)])
  const rpcPath = '**/rest/v1/rpc/book_workshop_slot'
  const waiting = pages.map(() => Promise.withResolvers())
  await Promise.all(pages.map(async (page, index) => {
    await page.goto('/#termine')
    await fillBooking(page, slot, 'Testperson ' + index)
    // Keep the real requests pending until both browser sessions have submitted.
    await page.route(rpcPath, (route) => waiting[index].resolve(route))
  }))
  const clicks = pages.map((page) => page.getByRole('button', { name: 'Verbindlich buchen' }).click())
  const [routes] = await Promise.all([Promise.all(waiting.map((entry) => entry.promise)), Promise.all(clicks)])
  const [first, second] = routes.map((route) => route.request().postDataJSON())
  const timestamp = first.p_starts_at
  assert.equal(second.p_starts_at, timestamp)
  assert.notEqual(first.p_request_id, second.p_request_id)
  const [bookings] = await Promise.all([
    Promise.all(pages.map((page) => page.waitForResponse(rpcPath))),
    Promise.all(routes.map((route) => route.continue())),
  ])
  const winner = bookings.findIndex((response) => response.ok())
  assert.equal(bookings.filter((response) => response.ok()).length, 1)
  assert.equal((await bookings[1 - winner].json()).code, 'P0002')
  await pages[winner].getByRole('heading', { name: 'Termin bestätigt' }).waitFor()
  const otherCustomer = pages[1 - winner]
  await otherCustomer.getByRole('alert').filter({ hasText: 'nicht mehr frei' }).waitFor()
  assert.ok(await otherCustomer.getByRole('button', { name: 'Verbindlich buchen' }).isDisabled())
  assert.equal(await otherCustomer.getByLabel('E-Mail-Adresse').inputValue(), slot.email)
  const matches = (await slot.appointments()).filter((a) => Date.parse(a.starts_at) === Date.parse(timestamp))
  assert.equal(matches.length, 1)
  assert.equal(matches[0].customer_name, 'Testperson ' + winner)
  assert.equal(matches[0].kind, 'repair_inspection')
  assert.equal(Date.parse(matches[0].ends_at) - Date.parse(timestamp), 30 * 60000)
})

async function signInAsAdmin(admin) {
  await admin.goto('/')
  await admin.getByRole('link', { name: 'Admin-Login', exact: true }).click()
  await admin.getByLabel('E-Mail-Adresse').fill(WORKSHOP_ADMIN_EMAIL)
  await admin.getByLabel('Passwort').fill(WORKSHOP_ADMIN_PASSWORD)
  await admin.getByRole('button', { name: 'Anmelden', exact: true }).click()
}

test('Eine Sperre im Adminbereich schließt die Mittagspause für Onlinebuchungen', async (t) => {
  const day = shiftDay(berlinDay(), 1)
  const reason = 'Mittagspause ' + randomUUID()
  const admin = await newPage(t)
  const customer = await newPage(t)
  const time = (start) => customer.getByRole('button', { name: start + ' Uhr', exact: true })
  await customer.goto('/#termine')
  await selectBookingDay(customer, day)
  await time('12:00').waitFor()
  await time('12:30').waitFor()

  await signInAsAdmin(admin)
  if (weekStart(day) !== weekStart(berlinDay())) await admin.getByRole('button', { name: 'Nächste Woche' }).click()
  await admin.getByRole('button', { name: 'Sperre', exact: true }).click()
  await admin.getByLabel('Beginn').fill(day + 'T12:00')
  await admin.getByLabel('Ende').fill(day + 'T13:00')
  await admin.getByLabel('Grund (optional)').fill(reason)
  await admin.getByRole('button', { name: 'Speichern', exact: true }).click()
  await admin.getByText('Sperre wurde gespeichert.').waitFor()

  await customer.reload()
  await selectBookingDay(customer, day)
  await time('11:30').waitFor()
  await time('13:00').waitFor()
  assert.equal(await time('12:00').count(), 0)
  assert.equal(await time('12:30').count(), 0)

  const block = admin.getByRole('listitem').filter({ hasText: reason })
  await block.getByRole('button', { name: 'Entfernen' }).click()
  await admin.getByRole('button', { name: 'Bestätigen', exact: true }).click()
  await admin.getByText('Eintrag wurde entfernt.').waitFor()
  await customer.reload()
  await selectBookingDay(customer, day)
  await time('12:00').waitFor()
  await time('12:30').waitFor()
})

test('Anhänger ohne technische Angaben veröffentlichen und einen echten Kilometerstand von null unterscheiden', async (t) => {
  const admin = await newPage(t)
  const customer = await newPage(t)
  const title = 'Tandemanhänger ' + randomUUID().slice(0, 8)
  await signInAsAdmin(admin)
  await admin.getByRole('link', { name: 'Fahrzeuginserate', exact: true }).click()
  await admin.getByRole('button', { name: 'Neues Inserat' }).click()
  await admin.getByLabel('Fahrzeugbezeichnung').fill(title)
  await admin.getByLabel('Preis (€)').fill('2450')
  await admin.getByLabel('Beschreibung').fill('Gebremster Anhänger mit zwei Achsen.')
  await admin.getByLabel('Fahrzeugfotos hinzufügen').setInputFiles(photo)
  await admin.getByAltText('Fahrzeugfoto 1').waitFor()
  await admin.getByLabel('Auf der Werkstattseite veröffentlichen').check()
  const save = () => admin.getByRole('button', { name: 'Inserat speichern' }).click()
  await save()
  const row = admin.getByRole('listitem').filter({ has: admin.getByRole('heading', { name: title }) })
  await row.waitFor()
  const url = await row.getByRole('link', { name: 'Inserat ansehen' }).getAttribute('href')
  const id = url.split('/').pop()
  t.after(async () => {
    const listing = await adminRpc('workshop_vehicle', { p_id: id, p_manage: true })
    if (listing) await adminRpc('remove_workshop_vehicle', { p_id: id, p_revision: listing.revision })
  })

  await customer.goto('/#fahrzeuge')
  const card = customer.getByRole('article').filter({ has: customer.getByRole('heading', { name: title }) })
  await card.getByRole('heading').waitFor()
  assert.doesNotMatch(await card.innerText(), /\bkm\b|\bEZ\b| · /)
  await card.getByRole('heading').click()
  await customer.getByRole('heading', { name: title }).waitFor()
  assert.equal(await customer.getByRole('term').count(), 0)
  await customer.getByRole('link', { name: 'Besichtigung buchen' }).waitFor()
  await customer.getByRole('link', { name: 'Frage per E-Mail' }).waitFor()

  const edit = () => row.getByRole('button', { name: 'Bearbeiten' }).click()
  const mileage = admin.getByLabel('Kilometerstand (km)')
  await edit()
  assert.equal(await mileage.inputValue(), '')
  await mileage.fill('0')
  await save()
  await row.waitFor()
  await customer.reload()
  await customer.getByText('0 km', { exact: true }).waitFor()
  await edit()
  await mileage.fill('')
  await save()
  await row.waitFor()
  await customer.reload()
  await customer.getByRole('heading', { name: title }).waitFor()
  assert.equal(await customer.getByRole('term').count(), 0)
})

test('Inserat mit Foto pflegen, E-Mail-Link prüfen und Fahrzeugbesichtigung buchen', async (t) => {
  const slot = bookingWindow(t, '11:00')
  const admin = await newPage(t)
  const customer = await newPage(t)
  const title = 'Kombi & TÜV ' + randomUUID().slice(0, 8)
  await signInAsAdmin(admin)
  await admin.getByRole('link', { name: 'Fahrzeuginserate', exact: true }).click()
  await admin.getByRole('button', { name: 'Neues Inserat' }).click()
  for (const [label, value] of [
    ['Fahrzeugbezeichnung', title], ['Preis (€)', '7990'], ['Erstzulassung', '2018-03'],
    ['Kilometerstand (km)', '80320'], ['Leistung (kW)', '81'], ['Kraftstoff', 'Benzin'],
    ['Getriebe', 'Manuell'], ['Beschreibung', 'Gepflegter Testwagen.'],
  ]) await admin.getByLabel(label, { exact: true }).fill(value)
  await admin.getByLabel('Fahrzeugfotos hinzufügen').setInputFiles(photo)
  await admin.getByAltText('Fahrzeugfoto 1').waitFor()
  await admin.getByRole('button', { name: 'Inserat speichern' }).click()
  await admin.getByText('Das Inserat ist als Entwurf gespeichert.').waitFor()
  const row = admin.getByRole('listitem').filter({ has: admin.getByRole('heading', { name: title }) })
  await row.getByRole('button', { name: 'Bearbeiten' }).click()
  const extraPhotos = await admin.evaluate(() => ['#346648', '#7283bc'].map((color) => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    context.fillStyle = color
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  }))
  await admin.getByLabel('Fahrzeugfotos hinzufügen').setInputFiles(extraPhotos.map((data, index) => ({
    name: 'ansicht-' + (index + 2) + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64'),
  })))
  await admin.getByAltText('Fahrzeugfoto 3').waitFor()
  await admin.getByLabel('Beschreibung').fill('Frische Inspektion und neue Reifen.')
  await admin.getByLabel('Auf der Werkstattseite veröffentlichen').check()
  await admin.getByRole('button', { name: 'Inserat speichern' }).click()
  await admin.getByText('Das Inserat ist veröffentlicht.').waitFor()

  await customer.goto('/#fahrzeuge')
  await checkOverviewGallery(customer, title)
  await checkTouchGallery(t, title)
  await customer.getByRole('link').filter({ has: customer.getByRole('heading', { name: title }) }).click()
  await customer.getByRole('heading', { name: title, exact: true }).waitFor()
  await customer.getByText('Frische Inspektion und neue Reifen.').waitFor()
  const dimensions = await customer.getByAltText(title + ', Ansicht 1').evaluate(async (img) => {
    await img.decode()
    return img.naturalWidth
  })
  assert.ok(dimensions > 0)
  const detailUrl = customer.url()
  const mail = new URL(await customer.getByRole('link', { name: 'Frage per E-Mail' }).getAttribute('href'))
  assert.equal(mail.protocol, 'mailto:')
  assert.equal(mail.pathname, workshop.email)
  assert.equal(mail.searchParams.get('subject'), 'Frage zum Fahrzeug: ' + title)
  assert.ok(mail.searchParams.get('body').includes(detailUrl))
  assert.ok(mail.searchParams.get('body').includes(title))

  await customer.getByRole('link', { name: 'Besichtigung buchen' }).click()
  await fillBooking(customer, slot, 'Testkunde')
  await customer.getByRole('button', { name: 'Verbindlich buchen' }).click()
  await customer.getByRole('heading', { name: 'Termin bestätigt' }).waitFor()
  const matches = (await slot.appointments()).filter((a) => a.email === slot.email)
  assert.equal(matches.length, 1)
  assert.equal(matches[0].vehicle_id, new URL(detailUrl).pathname.split('/').pop())
  assert.equal(matches[0].vehicle, title)

  await checkAdminLoginNavigation(customer, detailUrl)

  await row.getByRole('button', { name: 'Bearbeiten' }).click()
  await admin.getByRole('button', { name: 'Inserat entfernen' }).click()
  await admin.getByRole('button', { name: 'Entfernen bestätigen' }).click()
  await admin.getByText('Das Inserat wurde entfernt.').waitFor()
  await customer.goto(detailUrl)
  await customer.getByRole('heading', { name: 'Dieses Fahrzeug wird nicht mehr angeboten.' }).waitFor()
})
