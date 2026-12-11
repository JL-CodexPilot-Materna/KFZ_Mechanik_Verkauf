import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Mail, Wrench } from 'lucide-react'
import { BookingCalendar } from '../calendar/BookingCalendar'
import { AdminLoginLink } from '../AdminLoginLink'
import { errorMessage } from '../calendar/supabase'
import { workshop } from '../workshop'
import { VehicleCardGallery } from './VehicleCardGallery'
import { distanceLabel, jpegUrl, loadVehicle, priceLabel, registrationLabel, vehiclePath, type Vehicle, type VehicleCard } from './vehicles'

export function VehicleList({ vehicles, error, reload }: { vehicles?: VehicleCard[]; error?: string; reload: () => void }) {
  return <section className="container section vehicle-section" id="fahrzeuge" aria-labelledby="vehicles-title">
    <div className="section-heading"><h2 id="vehicles-title">Fahrzeuge zum Verkauf</h2></div>
    {error ? <p role="alert">{error} <button type="button" onClick={reload}>Erneut laden</button></p>
      : !vehicles ? <p role="status">Angebote werden geladen …</p>
      : !vehicles.length ? <p>Aktuell stehen keine Fahrzeuge zum Verkauf.</p>
      : <div className="vehicle-grid">{vehicles.map((car) => <VehicleListingCard key={car.id} car={car} />)}</div>}
  </section>
}

function VehicleListingCard({ car }: { car: VehicleCard }) {
  const registration = registrationLabel(car.first_registration)
  const summary = [registration && 'EZ ' + registration, distanceLabel(car.mileage), car.fuel].filter(Boolean).join(' · ')
  return <article className="vehicle-card">
    <VehicleCardGallery key={car.revision} car={car} />
    <a className="vehicle-card-copy" href={vehiclePath(car.id)}>
      <h3>{car.title}</h3>
      {summary && <p>{summary}</p>}
      <div className="vehicle-card-price"><strong>{priceLabel(car.price)}</strong><ArrowUpRight size={20} aria-hidden="true" /></div>
    </a>
  </article>
}

function VehicleSpecs({ car }: { car: Vehicle }) {
  const facts = [
    ['Erstzulassung', registrationLabel(car.first_registration)],
    ['Kilometerstand', distanceLabel(car.mileage)],
    ['Leistung', car.power_kw === null ? null : car.power_kw + ' kW'],
    ['Kraftstoff', car.fuel],
    ['Getriebe', car.transmission],
  ].filter(([, value]) => value)
  if (!facts.length) return null
  return <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

export function VehiclePage({ id }: { id: string }) {
  const [car, setCar] = useState<Vehicle | null>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [photo, setPhoto] = useState(0)
  useEffect(() => {
    let active = true
    loadVehicle(id)
      .then((value) => { if (active) setCar(value) })
      .catch((reason: unknown) => { if (active) setError(errorMessage(reason)) })
    return () => { active = false }
  }, [id, revision])
  useEffect(() => {
    if (car) document.title = car.title + ' · ' + workshop.name
  }, [car])
  const mailQuery = new URLSearchParams()
  if (car) {
    mailQuery.set('subject', 'Frage zum Fahrzeug: ' + car.title)
    mailQuery.set('body', 'Guten Tag,\r\n\r\nich interessiere mich für ' + car.title + '.\r\n'
      + new URL(vehiclePath(car.id), window.location.origin).href + '\r\n\r\nMeine Frage: ')
  }
  return <>
    <header className="site-header"><div className="container header-inner">
      <a className="brand" href="/"><span className="brand-icon"><Wrench size={21} aria-hidden="true" /></span>{workshop.name}</a>
      <nav aria-label="Hauptnavigation">
        <a className="button button-text" href="/#fahrzeuge"><ArrowLeft size={17} aria-hidden="true" /> Alle Fahrzeuge</a>
        <AdminLoginLink />
      </nav>
    </div></header>
    <main>
      <section className="container section vehicle-detail">
        {error ? <p role="alert">{error} <button type="button" onClick={() => { setError(''); setRevision((value) => value + 1) }}>Erneut laden</button></p>
          : car === undefined ? <p role="status">Inserat wird geladen …</p>
          : car === null ? <h1>Dieses Fahrzeug wird nicht mehr angeboten.</h1>
          : <>
            <div className="vehicle-gallery">
              <img className="vehicle-main-photo" src={jpegUrl(car.photos[photo])} alt={car.title + ', Ansicht ' + (photo + 1)} />
              {car.photos.length > 1 && <div className="vehicle-thumbnails" role="group" aria-label="Fahrzeugfotos">
                {car.photos.map((image, index) => <button key={index} type="button" aria-label={'Foto ' + (index + 1) + ' anzeigen'}
                  aria-pressed={index === photo} onClick={() => setPhoto(index)}><img alt="" src={jpegUrl(image)} /></button>)}
              </div>}
            </div>
            <div className="vehicle-facts">
              <h1>{car.title}</h1>
              <p className="vehicle-price">{priceLabel(car.price)}</p>
              <VehicleSpecs car={car} />
              <div className="form-actions">
                <a className="button button-primary" href="#termine">Besichtigung buchen <ArrowUpRight size={17} aria-hidden="true" /></a>
                <a className="button button-text" href={'mailto:' + workshop.email + '?' + mailQuery.toString().replaceAll('+', '%20')}>
                  <Mail size={17} aria-hidden="true" /> Frage per E-Mail</a>
              </div>
            </div>
            <div className="vehicle-description"><h2>Fahrzeugbeschreibung</h2><p>{car.description}</p></div>
          </>}
      </section>
      {car && <BookingCalendar vehicle={car} />}
    </main>
  </>
}
