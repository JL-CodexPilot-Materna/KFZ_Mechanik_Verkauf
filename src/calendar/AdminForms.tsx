import { useState, type FormEvent } from 'react'
import { appointmentKinds, appointmentSources, field, weekdays, type Appointment, type AppointmentKind, type Block, type BookingHours } from './calendar-model'
import { berlinInput } from './dates'
import { errorMessage, rpc } from './supabase'

function useSave(onSaved: () => void) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>, save: (values: FormData) => Promise<boolean>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const values = new FormData(form)
    setSaving(true)
    setError('')
    try {
      if (await save(values)) {
        form.reset()
        onSaved()
      }
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setSaving(false)
    }
  }

  return { saving, error, submit }
}

type FormProps<T> = {
  entry?: T
  onSaved: () => void
  onCancel: () => void
}

export function HoursForm({ entry, onSaved, onCancel }: FormProps<BookingHours>) {
  const { saving, error, submit } = useSave(onSaved)
  return (
    <form className="calendar-form admin-editor" onSubmit={(event) => submit(event, async (values) => {
      await rpc('save_workshop_hours', {
        p_id: entry?.id ?? null,
        p_weekday: Number(field(values, 'weekday')),
        p_opens_at: field(values, 'start'),
        p_closes_at: field(values, 'end'),
      })
      return true
    })}>
      <h3>{entry ? 'Buchungszeit bearbeiten' : 'Buchungszeit hinzufügen'}</h3>
      <fieldset disabled={saving}>
        <label>Wochentag<select name="weekday" defaultValue={entry?.weekday ?? 1}>
          {weekdays.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
        </select></label>
        <div className="form-columns">
          <label>Von<input type="time" name="start" min="00:00" step={1800} required defaultValue={entry?.opens_at.slice(0, 5) ?? '08:00'} /></label>
          <label>Bis<input type="time" name="end" min="00:00" step={1800} required defaultValue={entry?.closes_at.slice(0, 5) ?? '12:00'} /></label>
        </div>
        <SaveButtons onCancel={onCancel} />
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}

export function BlockForm({ entry, onSaved, onCancel }: FormProps<Block>) {
  const { saving, error, submit } = useSave(onSaved)
  const [conflicts, setConflicts] = useState(0)
  return (
    <form className="calendar-form admin-editor" onChange={() => setConflicts(0)} onSubmit={(event) => submit(event, async (values) => {
      const result = await rpc<{ saved: boolean; conflicts: number }>('save_workshop_block', {
        p_id: entry?.id ?? null,
        p_local_start: field(values, 'start'),
        p_local_end: field(values, 'end'),
        p_reason: field(values, 'reason'),
        p_confirm_conflicts: conflicts > 0,
      })
      setConflicts(result.saved ? 0 : result.conflicts)
      return result.saved
    })}>
      <h3>{entry ? 'Sperre bearbeiten' : 'Zeitraum sperren'}</h3>
      <fieldset disabled={saving}>
        <div className="form-columns">
          <label>Beginn<input type="datetime-local" name="start" required defaultValue={entry && berlinInput(entry.starts_at)} /></label>
          <label>Ende<input type="datetime-local" name="end" required defaultValue={entry && berlinInput(entry.ends_at)} /></label>
        </div>
        <label>Grund (optional)<input name="reason" maxLength={200} defaultValue={entry?.reason} /></label>
        {conflicts > 0 && <p className="calendar-notice" role="alert">
          {conflicts === 1 ? 'Ein bestätigter Termin liegt' : conflicts + ' bestätigte Termine liegen'} in diesem Zeitraum.
          Prüfen Sie die betroffenen Termine und verschieben oder stornieren Sie sie bei Bedarf einzeln.
        </p>}
        <SaveButtons onCancel={onCancel} label={conflicts ? 'Sperre trotzdem speichern' : undefined} />
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}

export function AppointmentForm({ entry, onSaved, onCancel }: FormProps<Appointment>) {
  const { saving, error, submit } = useSave(onSaved)
  const [kind, setKind] = useState<AppointmentKind>(entry?.kind ?? 'repair_inspection')
  const online = entry?.source === 'online'
  return (
    <form className="calendar-form admin-editor" onSubmit={(event) => submit(event, async (values) => {
      await rpc('save_workshop_appointment', {
        p_id: entry?.id ?? null,
        p_local_start: field(values, 'start'),
        p_kind: kind,
        p_source: entry?.source ?? field(values, 'source'),
        p_customer_name: field(values, 'name'),
        p_email: field(values, 'email'),
        p_phone: field(values, 'phone'),
        p_vehicle: field(values, 'vehicle'),
        p_notes: field(values, 'notes'),
      })
      return true
    })}>
      <h3>{entry ? 'Termin bearbeiten' : 'Termin manuell eintragen'}</h3>
      <fieldset disabled={saving}>
        <div className="form-columns">
          <label>Terminbeginn<input type="datetime-local" name="start" step={1800} required defaultValue={entry && berlinInput(entry.starts_at)} /></label>
          {entry
            ? <label>Herkunft<input value={appointmentSources[entry.source]} readOnly /></label>
            : <label>Vereinbart per<select name="source"><option value="phone">Telefon</option><option value="email">E-Mail</option></select></label>}
        </div>
        <label>Terminart<select value={kind} onChange={(event) => setKind(event.target.value as AppointmentKind)}>
          {Object.entries(appointmentKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {kind === 'vehicle_viewing' && <label>Fahrzeug<input name="vehicle" required maxLength={120} defaultValue={entry?.vehicle} /></label>}
        <label>Name<input name="name" required minLength={2} maxLength={100} defaultValue={entry?.customer_name} /></label>
        <div className="form-columns">
          <label>E-Mail-Adresse<input type="email" name="email" maxLength={254} required={online} defaultValue={entry?.email ?? ''} /></label>
          <label>Telefonnummer<input type="tel" name="phone" maxLength={40} required={online} defaultValue={entry?.phone ?? ''} /></label>
        </div>
        <label>Interne Notiz (optional)<textarea name="notes" rows={2} maxLength={500} defaultValue={entry?.notes} /></label>
        <SaveButtons onCancel={onCancel} />
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  )
}

function SaveButtons({ onCancel, label = 'Speichern' }: { onCancel: () => void; label?: string }) {
  return <div className="form-actions">
    <button className="button button-primary" type="submit">{label}</button>
    <button className="button button-text" type="button" onClick={onCancel}>Abbrechen</button>
  </div>
}
