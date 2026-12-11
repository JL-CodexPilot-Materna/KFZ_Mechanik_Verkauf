import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { CalendarClock, Plus } from 'lucide-react'
import { workshop } from '../workshop'
import { AppointmentForm, BlockForm, HoursForm } from './AdminForms'
import { appointmentKinds, appointmentSources, field, weekdays, type Appointment, type Block, type BookingHours, type Schedule } from './calendar-model'
import { appointmentLabel, berlinDay, shiftDay, weekStart } from './dates'
import { errorMessage, rpc, supabase } from './supabase'
import { WeekNavigation } from './WeekNavigation'
import { VehicleManager } from '../vehicles/VehicleManager'

type Editor =
  | { type: 'hours'; entry?: BookingHours }
  | { type: 'block'; entry?: Block }
  | { type: 'appointment'; entry?: Appointment }

export function AdminPage() {
  const [session, setSession] = useState<Session | null>()
  const [permission, setPermission] = useState<{ id: string; allowed?: boolean; error?: string }>()
  const [authError, setAuthError] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const userId = session?.user.id

  useEffect(() => {
    const auth = supabase?.auth
    if (!auth) return
    const { data: { subscription } } = auth.onAuthStateChange((_event, next) => setSession(next))
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!userId) return
    let active = true
    rpc<boolean>('is_workshop_admin')
      .then((allowed) => { if (active) setPermission({ id: userId, allowed }) })
      .catch((reason: unknown) => { if (active) setPermission({ id: userId, error: errorMessage(reason) }) })
    return () => { active = false }
  }, [userId])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || signingIn) return
    const values = new FormData(event.currentTarget)
    setSigningIn(true)
    setAuthError('')
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: field(values, 'email'),
        password: String(values.get('password') ?? ''),
      })
      if (error) setAuthError('Anmeldung fehlgeschlagen. Prüfen Sie E-Mail-Adresse und Passwort.')
    } catch {
      setAuthError('Die Anmeldung ist gerade nicht erreichbar.')
    } finally {
      setSigningIn(false)
    }
  }

  async function signOut() {
    const { error } = await supabase!.auth.signOut({ scope: 'local' })
    if (error) setAuthError('Die Abmeldung ist fehlgeschlagen. Bitte versuchen Sie es erneut.')
    else { setPermission(undefined); setAuthError('') }
  }

  const access = permission?.id === userId ? permission : undefined
  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <a className="brand" href="/"><span className="brand-icon"><CalendarClock size={21} aria-hidden="true" /></span>{workshop.name}</a>
          {session && <button type="button" className="button button-text" onClick={signOut}>Abmelden</button>}
        </div>
      </header>
      <main className="container section admin-page">
        <div className="section-heading">
          <h1>Werkstattverwaltung</h1>
        </div>
        {!supabase ? <p className="calendar-notice">Supabase muss eingerichtet werden, bevor Sie sich anmelden können.</p>
          : session === undefined ? <p role="status">Anmeldung wird geprüft …</p>
          : session === null ? (
            <form className="calendar-panel calendar-form login-panel" onSubmit={signIn}>
              <fieldset disabled={signingIn}>
                <label>E-Mail-Adresse<input name="email" type="email" autoComplete="username" required /></label>
                <label>Passwort<input name="password" type="password" autoComplete="current-password" required /></label>
                <button className="button button-primary" type="submit">{signingIn ? 'Anmeldung läuft …' : 'Anmelden'}</button>
              </fieldset>
            </form>
          ) : !access ? <p role="status">Berechtigung wird geprüft …</p>
          : access.error ? <p role="alert">{access.error}</p>
          : access.allowed ? <AdminWorkspace key={userId} />
          : <p role="alert">Dieses Konto ist für die Werkstattverwaltung nicht freigeschaltet.</p>}
        {authError && <p className="form-error" role="alert">{authError}</p>}
      </main>
    </>
  )
}

function AdminWorkspace() {
  const [section, setSection] = useState(window.location.hash === '#fahrzeuge' ? 'fahrzeuge' : 'kalender')
  useEffect(() => {
    const selectSection = () => setSection(window.location.hash === '#fahrzeuge' ? 'fahrzeuge' : 'kalender')
    window.addEventListener('hashchange', selectSection)
    return () => window.removeEventListener('hashchange', selectSection)
  }, [])
  return <>
    <nav className="admin-sections" aria-label="Werkstattverwaltung">
      <a href="#kalender" aria-current={section === 'kalender' ? 'page' : undefined}>Terminkalender</a>
      <a href="#fahrzeuge" aria-current={section === 'fahrzeuge' ? 'page' : undefined}>Fahrzeuginserate</a>
    </nav>
    {section === 'kalender' ? <ScheduleManager /> : <VehicleManager />}
  </>
}

function ScheduleManager() {
  const [week, setWeek] = useState(() => weekStart(berlinDay()))
  const [result, setResult] = useState<{ week: string; data?: Schedule; error?: string }>()
  const [revision, setRevision] = useState(0)
  const [editor, setEditor] = useState<Editor>()
  const [confirm, setConfirm] = useState<{ type: Editor['type']; id: string }>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    rpc<Schedule>('workshop_admin_schedule', { p_from: week, p_until: shiftDay(week, 7) })
      .then((data) => { if (active) setResult({ week, data }) })
      .catch((reason: unknown) => { if (active) setResult({ week, error: errorMessage(reason) }) })
    return () => { active = false }
  }, [week, revision])

  function openEditor(next: Editor) {
    setConfirm(undefined)
    setEditor(next)
    setNotice('')
    setError('')
  }

  function saved(message: string) {
    setNotice(message)
    setEditor(undefined)
    setConfirm(undefined)
    setRevision((value) => value + 1)
  }

  async function remove() {
    if (!confirm || busy) return
    setBusy(true)
    setError('')
    try {
      await rpc('remove_workshop_schedule_entry', { p_type: confirm.type, p_id: confirm.id })
      saved(confirm.type === 'appointment' ? 'Termin wurde storniert.' : 'Eintrag wurde entfernt.')
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  const current = result?.week === week ? result : undefined
  const schedule = current?.data
  return (
    <>
      <div className="admin-toolbar">
        <WeekNavigation week={week} onChange={setWeek} />
        <div className="form-actions">
          <button className="button button-text" type="button" onClick={() => openEditor({ type: 'block' })}><Plus size={16} aria-hidden="true" /> Sperre</button>
          <button className="button button-text" type="button" onClick={() => openEditor({ type: 'hours' })}><Plus size={16} aria-hidden="true" /> Buchungszeit</button>
          <button className="button button-primary" type="button" onClick={() => openEditor({ type: 'appointment' })}><Plus size={16} aria-hidden="true" /> Manueller Termin</button>
        </div>
      </div>
      <p className="small-text">Zeitzone Europe/Berlin · 30 Minuten pro Termin</p>
      <p className="small-text">Standardmäßig sind Besichtigungen täglich von 08:00 bis 17:00 Uhr buchbar. Für Urlaub, Krankheit oder einzelne Pausen wählen Sie „Sperre“.</p>
      {editor?.type === 'hours' && <HoursForm key={editor.entry?.id ?? 'new-hours'} entry={editor.entry} onSaved={() => saved('Buchungszeit wurde gespeichert.')} onCancel={() => setEditor(undefined)} />}
      {editor?.type === 'block' && <BlockForm key={editor.entry?.id ?? 'new-block'} entry={editor.entry} onSaved={() => saved('Sperre wurde gespeichert.')} onCancel={() => setEditor(undefined)} />}
      {editor?.type === 'appointment' && <AppointmentForm key={editor.entry?.id ?? 'new-appointment'} entry={editor.entry} onSaved={() => saved('Termin wurde gespeichert. Wählen Sie bei Bedarf die Woche des Termins.')} onCancel={() => setEditor(undefined)} />}
      {confirm && <div className="calendar-notice">
        <p>{confirm.type === 'appointment' ? 'Diesen Termin stornieren?' : 'Diesen Eintrag entfernen?'}</p>
        <div className="form-actions">
          <button className="button button-primary" type="button" disabled={busy} onClick={remove}>Bestätigen</button>
          <button className="button button-text" type="button" disabled={busy} onClick={() => setConfirm(undefined)}>Abbrechen</button>
        </div>
      </div>}
      {notice && <p className="calendar-notice" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!current && <p role="status">Kalender wird geladen …</p>}
      {current?.error && <p role="alert">{current.error} <button type="button" onClick={() => setRevision((value) => value + 1)}>Erneut laden</button></p>}
      {schedule && (
        <div className="admin-grid">
          <section className="calendar-panel admin-appointments" aria-labelledby="admin-appointments-title">
            <h2 id="admin-appointments-title">Termine dieser Woche</h2>
            {schedule.appointments.length === 0 && <p>Keine Termine eingetragen.</p>}
            <ul className="admin-entries">
              {schedule.appointments.map((entry) => {
                const blocked = schedule.blocks.some((block) =>
                  Date.parse(block.starts_at) < Date.parse(entry.ends_at) && Date.parse(block.ends_at) > Date.parse(entry.starts_at))
                return <li key={entry.id}>
                  <strong>{appointmentLabel(entry.starts_at)} · {entry.customer_name}</strong>
                  <p>{appointmentKinds[entry.kind]} · {appointmentSources[entry.source]}</p>
                  {entry.vehicle && <p>{entry.vehicle}</p>}
                  {(entry.email || entry.phone) && <p>{[entry.email, entry.phone].filter(Boolean).join(' · ')}</p>}
                  {entry.notes && <p>{entry.notes}</p>}
                  {blocked && <p className="form-error">Überschneidung mit einer Sperre</p>}
                  <EntryActions onEdit={() => openEditor({ type: 'appointment', entry })}
                    onRemove={() => setConfirm({ type: 'appointment', id: entry.id })} removeLabel="Stornieren" />
                </li>
              })}
            </ul>
          </section>
          <section className="calendar-panel" aria-labelledby="admin-hours-title">
            <h2 id="admin-hours-title">Wöchentliche Buchungszeiten</h2>
            {schedule.hours.length === 0 && <p>Keine Buchungszeiten eingerichtet.</p>}
            <ul className="admin-entries">
              {schedule.hours.map((entry) => <li key={entry.id}>
                <strong>{weekdays[entry.weekday - 1]}</strong>
                <p>{entry.opens_at.slice(0, 5)}–{entry.closes_at.slice(0, 5)} Uhr</p>
                <EntryActions onEdit={() => openEditor({ type: 'hours', entry })}
                  onRemove={() => setConfirm({ type: 'hours', id: entry.id })} />
              </li>)}
            </ul>
          </section>
          <section className="calendar-panel" aria-labelledby="admin-blocks-title">
            <h2 id="admin-blocks-title">Sperren dieser Woche</h2>
            {schedule.blocks.length === 0 && <p>Keine Sperren eingetragen.</p>}
            <ul className="admin-entries">
              {schedule.blocks.map((entry) => <li key={entry.id}>
                <strong>{entry.reason || 'Gesperrter Zeitraum'}</strong>
                <p>{appointmentLabel(entry.starts_at)} bis {appointmentLabel(entry.ends_at)}</p>
                <EntryActions onEdit={() => openEditor({ type: 'block', entry })}
                  onRemove={() => setConfirm({ type: 'block', id: entry.id })} />
              </li>)}
            </ul>
          </section>
        </div>
      )}
    </>
  )
}

function EntryActions({ onEdit, onRemove, removeLabel = 'Entfernen' }: { onEdit: () => void; onRemove: () => void; removeLabel?: string }) {
  return <div className="entry-actions">
    <button className="button button-text" type="button" onClick={onEdit}>Bearbeiten</button>
    <button className="button button-text" type="button" onClick={onRemove}>{removeLabel}</button>
  </div>
}
