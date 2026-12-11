import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CalendarDays, Check } from 'lucide-react'
import { appointmentKinds, field, type AppointmentKind } from './calendar-model'
import { appointmentLabel, berlinDay, berlinTime, dayLabel, shiftDay, weekStart } from './dates'
import { CalendarError, errorMessage, rpc, supabase } from './supabase'
import { WeekNavigation } from './WeekNavigation'
import type { VehicleCard } from '../vehicles/vehicles'

type Slot = { starts_at: string }

type VehicleChoice = Pick<VehicleCard, 'id' | 'title'>

export function BookingCalendar({ vehicle, vehicles }: { vehicle?: VehicleChoice; vehicles?: VehicleChoice[] }) {
  const today = berlinDay()
  const firstWeek = weekStart(today)
  const [week, setWeek] = useState(firstWeek)
  const [result, setResult] = useState<{ week: string; slots?: Slot[]; error?: string }>()
  const [revision, setRevision] = useState(0)
  const [day, setDay] = useState(today)
  const [slot, setSlot] = useState('')
  const [kind, setKind] = useState<AppointmentKind>(vehicle ? 'vehicle_viewing' : 'repair_inspection')
  const [viewingTitle, setViewingTitle] = useState('')
  const [booking, setBooking] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const request = useRef<{ id: string; payload: string } | null>(null)

  useEffect(() => {
    if (!supabase) return
    let active = true
    rpc<Slot[]>('available_workshop_slots', { p_from: week, p_until: shiftDay(week, 7) })
      .then((slots) => { if (active) setResult({ week, slots }) })
      .catch((reason: unknown) => { if (active) setResult({ week, error: errorMessage(reason) }) })
    return () => { active = false }
  }, [week, revision])

  const current = result?.week === week ? result : undefined
  const slots = current?.slots ?? []
  const selectedDay = day >= week && day < shiftDay(week, 7) && day >= today ? day : week < today ? today : week

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!slot || saving) return
    const form = new FormData(event.currentTarget)
    const contact = {
      p_starts_at: slot,
      p_customer_name: field(form, 'name'),
      p_email: field(form, 'email'),
      p_phone: field(form, 'phone'),
    }
    const choice = vehicle ?? vehicles?.find((item) => item.id === field(form, 'vehicle_id'))
    const viewing = kind === 'vehicle_viewing'
    if (viewing && !choice) { setError('Bitte wählen Sie ein inseriertes Fahrzeug.'); return }
    const payload = viewing ? { ...contact, p_vehicle_id: choice!.id } : { ...contact, p_kind: kind, p_vehicle: '' }
    const signature = JSON.stringify(payload)
    if (request.current?.payload !== signature) request.current = { id: crypto.randomUUID(), payload: signature }
    setSaving(true)
    setError('')
    try {
      const confirmed = await rpc<string>(viewing ? 'book_vehicle_viewing' : 'book_workshop_slot', { ...payload, p_request_id: request.current.id })
      setViewingTitle(viewing ? choice!.title : '')
      setBooking(confirmed)
      setSlot('')
      setRevision((value) => value + 1)
      request.current = null
    } catch (reason) {
      if (reason instanceof CalendarError && reason.code === 'P0002') request.current = null
      setError(errorMessage(reason))
      setRevision((value) => value + 1)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="container section booking-section" id="termine" aria-labelledby="booking-title">
      <div className="section-heading">
        <h2 id="booking-title"><CalendarDays size={32} aria-hidden="true" /> Besichtigung buchen</h2>
        <p>{vehicle ? 'Besichtigung für ' + vehicle.title + '. ' : ''}Wählen Sie einen freien Termin von 30 Minuten. Ihre Buchung wird direkt bestätigt.</p>
      </div>
      {!supabase ? <p className="calendar-notice">Die Online-Buchung ist noch nicht eingerichtet.</p> : (
        <div className="booking-grid">
          <div className="calendar-panel">
            <WeekNavigation week={week} min={firstWeek} max={weekStart(shiftDay(today, 59))} onChange={(value) => {
              if (!saving) { setWeek(value); setSlot(''); setError('') }
            }} />
            <div className="calendar-days" role="group" aria-label="Tag wählen">
              {Array.from({ length: 7 }, (_, index) => {
                const date = shiftDay(week, index)
                return <button type="button" key={date} aria-pressed={date === selectedDay} disabled={saving || date < today || date > shiftDay(today, 59)}
                  onClick={() => { setDay(date); setSlot(''); setError('') }}>{dayLabel(date, true)}</button>
              })}
            </div>
            <div className="slot-area">
              {!current && <p role="status">Freie Zeiten werden geladen …</p>}
              {current?.error && <p role="alert">{current.error} <button type="button" onClick={() => setRevision((value) => value + 1)}>Erneut laden</button></p>}
              {current?.slots && (
                <>
                  <p><strong>{dayLabel(selectedDay)}</strong></p>
                  {slots.some(({ starts_at }) => berlinDay(starts_at) === selectedDay) ? (
                    <div className="calendar-slots" role="group" aria-label="Freie Uhrzeiten">
                      {slots.filter(({ starts_at }) => berlinDay(starts_at) === selectedDay).map(({ starts_at }) => (
                        <button type="button" key={starts_at} aria-pressed={slot === starts_at} disabled={saving}
                          onClick={() => { setSlot(starts_at); setBooking(''); setError('') }}>{berlinTime(starts_at)} Uhr</button>
                      ))}
                    </div>
                  ) : <p>Für diesen Tag sind keine freien Termine verfügbar.</p>}
                </>
              )}
            </div>
            <p className="small-text">Alle Zeiten gelten in der Zeitzone Europe/Berlin.</p>
          </div>

          <div className="calendar-panel booking-details">
            {booking ? (
              <div role="status">
                <h3><Check size={23} aria-hidden="true" /> Termin bestätigt</h3>
                <p>{appointmentLabel(booking)}</p>
                {viewingTitle && <p>{viewingTitle}</p>}
                <p className="small-text">Die Besichtigung dauert 30 Minuten.</p>
              </div>
            ) : slot ? (
              <form className="calendar-form" onSubmit={book}>
                <h3>Ihre Buchung</h3>
                <p>{appointmentLabel(slot)}</p>
                <fieldset disabled={saving}>
                  {vehicle ? <p><strong>Fahrzeugbesichtigung</strong><br />{vehicle.title}</p> : <>
                    <label>Terminart<select value={kind} onChange={(event) => setKind(event.target.value as AppointmentKind)}>
                      {Object.entries(appointmentKinds).map(([value, label]) => <option key={value} value={value}
                        disabled={value === 'vehicle_viewing' && !vehicles?.length}>{label}</option>)}
                    </select></label>
                    {kind === 'vehicle_viewing' && <label>Fahrzeug<select name="vehicle_id" required defaultValue="">
                      <option value="" disabled>Fahrzeug auswählen</option>
                      {vehicles?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                    </select></label>}
                  </>}
                  <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={100} /></label>
                  <label>E-Mail-Adresse<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
                  <label>Telefonnummer<input name="phone" type="tel" autoComplete="tel" required maxLength={40} /></label>
                  <button className="button button-primary" type="submit">{saving ? 'Buchung wird gespeichert …' : 'Verbindlich buchen'}</button>
                </fieldset>
                {error && <p className="form-error" role="alert">{error}</p>}
              </form>
            ) : (
              <p>Wählen Sie links einen Tag und eine freie Uhrzeit aus.</p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
