import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { migrate } from './database.mjs'

test('Entwurf, Galerie, Veröffentlichung und Buchung mit dauerhaftem Fahrzeugbezug', async () => {
  const db = new PGlite()
  const admin = randomUUID()
  const car = randomUUID()
  const request = randomUUID()
  const photo = Buffer.from([255, 216, 255, 224, 0, 0, 255, 217]).toString('base64')
  const list = async (manage = false) => (await db.query('select * from public.workshop_vehicles($1)', [manage])).rows
  const detail = async (manage = false) => (await db.query('select public.workshop_vehicle($1,$2) as car', [car, manage])).rows[0].car
  const save = (revision, published, title, photos = null, id = car) => db.query(`
    select public.save_workshop_vehicle($1,$2,$3,12500,'2018-05-01',95000,81,'Benzin','Manuell',
      'Fahrzeugbeschreibung',$4,$5,$6)
  `, [id, revision, title, published, photos?.[0] ?? null, photos])
  const remove = (revision) => db.query('select public.remove_workshop_vehicle($1,$2)', [car, revision])
  try {
    await migrate(db)
    await db.query('insert into auth.users values ($1)', [admin])
    await db.query('insert into workshop_private.admins values ($1)', [admin])
    await db.exec('set role anon')
    await assert.rejects(() => save(0, false, 'Test'), /permission denied/)
    await assert.rejects(() => remove(1), /permission denied/)
    await assert.rejects(() => list(true), /Kein Zugriff/)
    await db.exec('set role authenticated')
    await assert.rejects(() => save(0, false, 'Test'), /Kein Zugriff/)
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [admin])
    await save(0, false, 'Kombi', [])
    assert.equal((await list(true)).length, 1)
    assert.deepEqual(await list(), [])
    assert.equal(await detail(), null)
    await assert.rejects(() => save(1, true, 'Kombi'), /Foto/)
    await assert.rejects(() => save(1, true, 'Kombi', ['gar kein Bild']), /Fahrzeugfoto/)
    await save(1, true, 'Kombi', [photo, photo])
    await assert.rejects(() => save(1, true, 'Veraltet'), /geändert/)
    assert.equal((await detail(true)).photos.length, 2)

    await db.exec(`select public.save_workshop_hours(null,
      extract(isodow from (now() at time zone 'Europe/Berlin')::date + 1)::smallint, '10:00','11:00')`)
    const { day, start } = (await db.query(`select d::text as day, (d + time '10:00') at time zone 'Europe/Berlin' as start
      from (select (now() at time zone 'Europe/Berlin')::date + 1 as d) tomorrow`)).rows[0]
    const book = (id, vehicle = car) => db.query(`select public.book_vehicle_viewing(
      $1,$2,$3,'Testperson','kunde@example.test','0301234567')`, [id, start, vehicle])
    const legacyId = randomUUID()
    const bookByTitle = (id, title) => db.query(`select public.book_workshop_slot(
      $1,$2::timestamptz + interval '30 minutes','vehicle_viewing','Testperson','kunde@example.test','0301234567',$3)`,
    [id, start, title])
    const secondCar = randomUUID()
    await save(0, true, 'Kombi', [photo], secondCar)
    await db.exec('set role anon')
    await assert.rejects(() => bookByTitle(legacyId, 'Kombi'), /gewünschte Inserat/)
    await db.exec('set role authenticated')
    await db.query('select public.remove_workshop_vehicle($1,1)', [secondCar])
    await db.exec('set role anon')
    const [card] = await list()
    assert.equal(card.cover, photo)
    assert.equal(card.photo_count, 2)
    assert.equal(card.photos, undefined)
    assert.equal((await detail()).description, 'Fahrzeugbeschreibung')
    await bookByTitle(legacyId, 'Kombi')
    await book(request)
    await book(request)
    await assert.rejects(() => book(randomUUID()), /nicht mehr frei/)
    await assert.rejects(() => book(request, randomUUID()), /nicht mehr verfügbar/)
    await db.exec('set role authenticated')
    await save(2, false, 'Neuer Titel')
    assert.deepEqual((await detail(true)).photos, [photo, photo])
    await assert.rejects(() => book(randomUUID()), /nicht mehr angeboten/)
    await assert.rejects(() => bookByTitle(randomUUID(), 'Neuer Titel'), /nicht mehr angeboten/)
    await book(request)
    await save(3, true, 'Neuer Titel')
    await remove(4)
    assert.deepEqual(await list(true), [])
    assert.equal(await detail(true), null)
    await book(request)
    await assert.rejects(() => book(randomUUID()), /nicht mehr angeboten/)
    await bookByTitle(legacyId, 'Kombi')
    await assert.rejects(() => bookByTitle(randomUUID(), 'Kombi'), /nicht mehr angeboten/)
    const schedule = (await db.query('select public.workshop_admin_schedule($1::date,$1::date+1) as data', [day])).rows[0].data
    assert.deepEqual(schedule.appointments.map((a) => a.id), [request, legacyId])
    for (const appointment of schedule.appointments) {
      assert.equal(appointment.vehicle_id, car)
      assert.equal(appointment.vehicle, 'Kombi')
    }
  } finally { await db.close() }
})
