import { useState, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { field } from '../calendar/calendar-model'
import { errorMessage, rpc } from '../calendar/supabase'
import { makeCover, preparePhoto } from './photos'
import { distanceLabel, jpegUrl, loadVehicle, priceLabel, useVehicles, vehiclePath, type Vehicle } from './vehicles'

export function VehicleManager() {
  const { vehicles, error: loadError, reload } = useVehicles(true)
  const [editor, setEditor] = useState<Vehicle | 'new'>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function edit(id: string) {
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const car = await loadVehicle(id, true)
      if (!car) throw new Error('Das Inserat ist nicht mehr verfügbar.')
      setEditor(car)
    } catch (reason) { setError(errorMessage(reason)); reload() }
    finally { setLoading(false) }
  }

  function close(message = '') {
    setEditor(undefined)
    setNotice(message)
    reload()
  }

  if (editor) return <VehicleEditor car={editor === 'new' ? undefined : editor} onClose={close} />
  return <section aria-labelledby="admin-vehicles-title">
    <div className="admin-toolbar vehicle-toolbar"><h2 id="admin-vehicles-title">Fahrzeuginserate</h2>
      <button className="button button-primary" type="button" disabled={loading}
        onClick={() => { setError(''); setNotice(''); setEditor('new') }}><Plus size={17} aria-hidden="true" /> Neues Inserat</button>
    </div>
    {notice && <p className="calendar-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {loadError ? <p role="alert">{loadError} <button type="button" onClick={reload}>Erneut laden</button></p>
      : !vehicles || loading ? <p role="status">Inserate werden geladen …</p>
      : !vehicles.length ? <p>Es sind noch keine Inserate angelegt.</p>
      : <ul className="admin-entries calendar-panel vehicle-entries">{vehicles.map((car) => <li key={car.id}>
        {car.cover && <img src={jpegUrl(car.cover)} alt="" />}
        <div><h3>{car.title}</h3>
          <p>{[priceLabel(car.price), distanceLabel(car.mileage), car.published ? 'Veröffentlicht' : 'Entwurf'].filter(Boolean).join(' · ')}</p>
          <div className="entry-actions"><button className="button button-text" type="button" onClick={() => edit(car.id)}>Bearbeiten</button>
            {car.published && <a className="button button-text" href={vehiclePath(car.id)}>Inserat ansehen</a>}</div>
        </div>
      </li>)}</ul>}
  </section>
}

function VehicleEditor({ car, onClose }: { car?: Vehicle; onClose: (message?: string) => void }) {
  const [id] = useState(() => car?.id ?? crypto.randomUUID())
  const [photos, setPhotos] = useState<string[]>(car?.photos ?? [])
  const [published, setPublished] = useState(car?.published ?? false)
  const [busy, setBusy] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')

  async function addPhotos(files: File[]) {
    if (!files.length) return
    setError('')
    if (files.length + photos.length > 8) { setError('Pro Inserat sind höchstens acht Fotos möglich.'); return }
    setProcessing(true)
    try {
      const added: string[] = []
      for (const file of files) added.push(await preparePhoto(file))
      setPhotos([...photos, ...added])
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setProcessing(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || processing) return
    setError('')
    if (published && !photos.length) { setError('Bitte fügen Sie vor dem Veröffentlichen ein Foto hinzu.'); return }
    const form = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const changed = photos !== car?.photos
      const month = field(form, 'registration')
      const mileage = field(form, 'mileage')
      const power = field(form, 'power')
      await rpc('save_workshop_vehicle', {
        p_id: id, p_revision: car?.revision ?? 0, p_title: field(form, 'title'), p_price: Number(field(form, 'price')),
        p_first_registration: month ? month + '-01' : null, p_mileage: mileage ? Number(mileage) : null,
        p_power_kw: power ? Number(power) : null, p_fuel: field(form, 'fuel') || null, p_transmission: field(form, 'transmission') || null,
        p_description: field(form, 'description'), p_published: published, p_photos: changed ? photos : null,
        p_cover: changed && photos.length ? await makeCover(photos[0]) : null,
      })
      onClose(published ? 'Das Inserat ist veröffentlicht.' : 'Das Inserat ist als Entwurf gespeichert.')
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  async function remove() {
    if (!car || busy) return
    setBusy(true)
    setError('')
    try {
      await rpc('remove_workshop_vehicle', { p_id: car.id, p_revision: car.revision })
      onClose('Das Inserat wurde entfernt.')
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <form className="calendar-form admin-editor vehicle-editor" onSubmit={save}>
    <h2>{car ? 'Inserat bearbeiten' : 'Neues Inserat'}</h2>
    <fieldset disabled={busy || processing || confirmDelete}>
      <div className="form-columns">
        <label>Fahrzeugbezeichnung<input name="title" defaultValue={car?.title} placeholder="z. B. Škoda Octavia Combi 1.5 TSI" required maxLength={120} /></label>
        <label>Preis (€)<input name="price" type="number" step="0.01" min="0" max="99999999.99" defaultValue={car?.price} required /></label>
      </div>
      <fieldset>
        <legend>Technische Angaben (optional)</legend>
        <div className="form-columns">
          <label>Erstzulassung<input name="registration" type="month" defaultValue={car?.first_registration?.slice(0, 7)} /></label>
          <label>Kilometerstand (km)<input name="mileage" type="number" min="0" max="2147483647" defaultValue={car?.mileage ?? ''} /></label>
          <label>Leistung (kW)<input name="power" type="number" min="1" max="2147483647" defaultValue={car?.power_kw ?? ''} /></label>
          <label>Kraftstoff<input name="fuel" defaultValue={car?.fuel ?? ''} placeholder="z. B. Benzin" maxLength={60} /></label>
          <label>Getriebe<input name="transmission" defaultValue={car?.transmission ?? ''} placeholder="z. B. Automatik" maxLength={60} /></label>
        </div>
      </fieldset>
      <label>Beschreibung<textarea name="description" rows={5} defaultValue={car?.description} required maxLength={5000} /></label>
      <label>Fahrzeugfotos hinzufügen<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={photos.length === 8}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          void addPhotos(files)
        }} /></label>
      <p className="small-text">Bis zu acht Fotos als JPEG, PNG oder WebP mit je maximal 20 MB. Das erste Foto erscheint in der Übersicht.</p>
      {photos.length > 0 && <ol className="editor-photos">{photos.map((image, index) => <li key={index}>
        <img src={jpegUrl(image)} alt={'Fahrzeugfoto ' + (index + 1)} />
        {index === 0 ? <strong>Titelbild</strong> : <button type="button" onClick={() => setPhotos([image, ...photos.filter((_, n) => n !== index)])}>Als Titelbild</button>}
        <button type="button" aria-label={'Foto ' + (index + 1) + ' entfernen'} onClick={() => setPhotos(photos.filter((_, n) => n !== index))}>Entfernen</button>
      </li>)}</ol>}
      <label className="publish-option"><input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} />
        Auf der Werkstattseite veröffentlichen</label>
      <div className="form-actions"><button className="button button-primary" type="submit">Inserat speichern</button>
        <button className="button button-text" type="button" onClick={() => onClose()}>Abbrechen</button>
        {car && <button className="button button-text remove-vehicle" type="button" onClick={() => setConfirmDelete(true)}>Inserat entfernen</button>}
      </div>
    </fieldset>
    {processing && <p role="status">Fotos werden verkleinert …</p>}
    {busy && <p role="status">Änderung wird gespeichert …</p>}
    {confirmDelete && <div className="calendar-notice">
      <p>„{car?.title}“ mit allen Fotos entfernen? Bereits gebuchte Termine bleiben im Kalender.</p>
      <div className="form-actions"><button className="button button-primary" disabled={busy} type="button" onClick={remove}>Entfernen bestätigen</button>
        <button className="button button-text" disabled={busy} type="button" onClick={() => setConfirmDelete(false)}>Inserat behalten</button></div>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>
}
