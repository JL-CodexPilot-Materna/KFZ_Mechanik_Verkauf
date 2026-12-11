import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { migrate } from './database.mjs'

test('calendar migration, Supabase roles and booking lifecycle', async () => {
  const db = new PGlite()
  const admin = randomUUID()
  const guest = randomUUID()
  try {
    await migrate(db)
    await db.query('insert into auth.users values ($1), ($2)', [admin, guest])
    await db.query('insert into workshop_private.admins values ($1)', [admin])
    const dates = await db.query(`
      select ((now() at time zone 'Europe/Berlin')::date + 1)::text as day,
        ((now() at time zone 'Europe/Berlin')::date + 2)::text as next
    `)
    const { day, next } = dates.rows[0]
    // Imported bookings made before listings existed have a title but no vehicle_id.
    const historicalId = randomUUID()
    const historicalStart = '2020-05-04T10:00:00Z'
    await db.query(`insert into workshop_private.appointments
      (id, starts_at, ends_at, kind, source, customer_name, email, phone, vehicle)
      values ($1,$2::timestamptz,$2::timestamptz + interval '30 minutes','vehicle_viewing','online',
        'Anna Muster','anna@example.com','0123 456789','Früheres Angebot')`, [historicalId, historicalStart])
    const local = (time) => day + 'T' + time
    const utc = async (time) => (await db.query(
      "select ($1::timestamp at time zone 'Europe/Berlin')::text as start", [local(time)],
    )).rows[0].start
    const claim = (id) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
    const list = async () => (await db.query(`
      select to_char(starts_at at time zone 'Europe/Berlin', 'HH24:MI') as start
      from public.available_workshop_slots($1, $2)
    `, [day, next])).rows.map(({ start }) => start)
    const schedule = async () => (await db.query(
      'select public.workshop_admin_schedule($1, $2) as data', [day, next],
    )).rows[0].data

    await db.exec('set role anon')
    const replay = (email) => db.query(`select public.book_workshop_slot($1,$2,'vehicle_viewing',
      'Anna Muster',$3,'0123 456789','Früheres Angebot') as booked`, [historicalId, historicalStart, email])
    assert.equal(Date.parse((await replay('anna@example.com')).rows[0].booked), Date.parse(historicalStart))
    await assert.rejects(() => replay('andere@example.com'), /nicht mehr verfügbar/)
    const dailySlots = Array.from({ length: 18 }, (_, i) =>
      String(8 + Math.floor(i / 2)).padStart(2, '0') + (i % 2 ? ':30' : ':00'))
    const week = await db.query(`
      select (starts_at at time zone 'Europe/Berlin')::date::text as day,
        array_agg(to_char(starts_at at time zone 'Europe/Berlin', 'HH24:MI') order by starts_at) as slots
      from public.available_workshop_slots($1::date, $1::date + 7) group by 1
    `, [day])
    assert.equal(week.rows.length, 7)
    for (const date of week.rows) assert.deepEqual(date.slots, dailySlots, date.day)
    await assert.rejects(() => schedule(), /permission denied/)
    await assert.rejects(() => db.query('select * from workshop_private.appointments'), /permission denied/)
    await db.exec('set role authenticated')
    await claim(guest)
    assert.equal((await db.query('select public.is_workshop_admin() as admin')).rows[0].admin, false)
    await assert.rejects(() => schedule(), /Kein Zugriff/)
    await claim(admin)
    assert.equal((await db.query('select public.is_workshop_admin() as admin')).rows[0].admin, true)

    const holiday = await db.query(`select public.save_workshop_block(null, $1::date::timestamp,
      ($1::date + 2)::timestamp, 'Urlaub', false) as result`, [day])
    assert.equal(holiday.rows[0].result.saved, true)
    assert.equal((await db.query('select * from public.available_workshop_slots($1::date, $1::date + 2)', [day])).rows.length, 0)
    const [blockForHoliday] = (await schedule()).blocks
    await db.query("select public.remove_workshop_schedule_entry('block', $1)", [blockForHoliday.id])
    assert.deepEqual(await list(), dailySlots)

    const weekday = new Date(day + 'T12:00:00Z').getUTCDay() || 7
    const standardHours = (await schedule()).hours.find((h) => h.weekday === weekday)
    const saveHours = (start, end, id = null) => db.query(
      'select public.save_workshop_hours($1, $2::smallint, $3, $4)', [id, weekday, start, end])
    await saveHours('09:00', '12:00', standardHours.id)
    await saveHours('13:00', '15:00')
    await assert.rejects(() => saveHours('11:30', '12:30'), /überschneidet/)
    assert.equal((await list()).length, 10)
    assert.equal((await list()).includes('12:00'), false)

    const addBlock = async (start, end, confirm = false) => (await db.query(
      'select public.save_workshop_block(null, $1, $2, $3, $4) as result', [local(start), local(end), 'Pause', confirm],
    )).rows[0].result
    assert.deepEqual(await addBlock('10:15', '10:45'), { saved: true, conflicts: 0 })
    assert.deepEqual((await list()).slice(0, 3), ['09:00', '09:30', '11:00'])
    const manual = (time, id = null) => db.query(`
      select public.save_workshop_appointment($1, $2, 'repair_inspection', 'phone', 'Max Muster', '', '', '', '')
    `, [id, local(time)])
    await assert.rejects(() => manual('10:00'), /gesperrt/)
    await manual('09:00')
    const manualId = (await schedule()).appointments[0].id
    assert.equal((await list()).includes('09:00'), false)
    await manual('09:30', manualId)
    assert.equal((await list()).includes('09:00'), true)
    assert.equal((await list()).includes('09:30'), false)
    assert.deepEqual(await addBlock('09:00', '10:00'), { saved: false, conflicts: 1 })
    assert.equal((await list()).includes('09:00'), true)
    assert.deepEqual(await addBlock('09:00', '10:00', true), { saved: true, conflicts: 1 })
    assert.equal((await schedule()).appointments[0].id, manualId)

    await db.exec('set role anon')
    const book = async (time, id, phone = '0123 456789', kind = 'repair_inspection') => db.query(`
      select public.book_workshop_slot($1, $2, $3, 'Anna Muster', 'anna@example.com', $4, '') as booked
    `, [id, await utc(time), kind, phone])
    const requestId = randomUUID()
    await assert.rejects(() => book('11:00', requestId, ''), /Kontaktdaten/)
    await assert.rejects(() => book('11:00', requestId, '0123 456789', 'vehicle_viewing'), /Kontaktdaten/)
    await assert.rejects(() => book('10:30', requestId), /nicht mehr frei/)
    await book('11:00', requestId)
    await book('11:00', requestId)
    await assert.rejects(() => book('11:00', randomUUID()), /nicht mehr frei/)
    assert.equal((await list()).includes('11:00'), false)
    assert.deepEqual(Object.keys((await db.query(
      'select * from public.available_workshop_slots($1, $2) limit 1', [day, next],
    )).rows[0]), ['starts_at'])

    await db.exec('set role authenticated')
    await claim(admin)
    assert.equal((await schedule()).appointments.length, 2)
    await db.query("select public.remove_workshop_schedule_entry('appointment', $1)", [requestId])
    assert.equal((await list()).includes('11:00'), true)
    const blockStart = await utc('10:15')
    const block = (await schedule()).blocks.find(({ starts_at }) =>
      Date.parse(starts_at) === Date.parse(blockStart))
    await db.query("select public.remove_workshop_schedule_entry('block', $1)", [block.id])
    assert.equal((await list()).includes('10:00'), true)
  } finally {
    await db.close()
  }
})
