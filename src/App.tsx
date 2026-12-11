import { ArrowDown, ArrowUpRight, Check, Clock3, Mail, MapPin, Phone, Wrench, X } from 'lucide-react'
import workshopPhoto from './assets/werkstatt.png'
import { AdminPage } from './calendar/AdminPage'
import { AdminLoginLink } from './AdminLoginLink'
import { BookingCalendar } from './calendar/BookingCalendar'
import { workshop } from './workshop'
import { VehicleList, VehiclePage } from './vehicles/VehiclePages'
import { useVehicles } from './vehicles/vehicles'

export function App() {
  const path = window.location.pathname.replace(/\/$/, '')
  if (path === '/admin') return <AdminPage />
  const detail = /^\/fahrzeuge\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(path)
  if (detail) return <VehiclePage id={detail[1]} />
  return <WorkshopPage />
}

function WorkshopPage() {
  const listings = useVehicles()

  return (
    <>
      <a className="skip-link" href="#inhalt">Zum Inhalt springen</a>
      <header className="site-header" id="start">
        <div className="container header-inner">
          <a className="brand" href="#start">
            <span className="brand-icon"><Wrench size={21} aria-hidden="true" /></span>
            <span>{workshop.name}</span>
          </a>
          <nav aria-label="Hauptnavigation">
            <a href="#werkstatt" aria-current="page">Werkstatt</a>
            <a href="#leistungen">Leistungen</a>
            <a href="#fahrzeuge">Fahrzeuge</a>
            <a href="#termine">Termine</a>
            <a href="#kontakt">Kontakt <ArrowUpRight size={15} aria-hidden="true" /></a>
            <AdminLoginLink />
          </nav>
        </div>
      </header>

      <main id="inhalt">
        <section className="hero" id="werkstatt" aria-labelledby="hero-title">
          <div className="container hero-grid">
            <div className="hero-copy">
              <p className="eyebrow hero-location"><MapPin size={16} aria-hidden="true" /> {workshop.city}</p>
              <h1 id="hero-title">Ihre Kfz-Werkstatt vor Ort<span>.</span></h1>
              <p className="hero-description">Von der Fehlersuche bis zur Karosseriereparatur. Wir schauen uns Ihr Fahrzeug an und besprechen mit Ihnen, welche Arbeiten sinnvoll sind.</p>
              <div className="hero-actions">
                <a className="button button-primary" href="#termine">Termin buchen <ArrowUpRight size={19} aria-hidden="true" /></a>
                <a className="button button-text" href="#leistungen">Leistungen ansehen <ArrowDown size={17} aria-hidden="true" /></a>
              </div>
            </div>
            <img className="hero-photo" src={workshopPhoto} alt="Dunkler Kombi mit geöffneter Motorhaube in einer Kfz-Werkstatt" width={1536} height={1024} fetchPriority="high" />
          </div>
        </section>

        <section className="container section" id="leistungen" aria-labelledby="services-title">
          <div className="section-heading">
            <h2 id="services-title">Unsere Leistungen</h2>
          </div>
          <div className="service-grid">
            <article className="service-card offered">
              <div className="service-title"><span className="service-icon"><Check size={23} aria-hidden="true" /></span><h3>Das bieten wir an</h3></div>
              <ul>{workshop.services.map((service) => <li key={service}>{service}</li>)}</ul>
            </article>
            <article className="service-card excluded">
              <div className="service-title"><span className="service-icon"><X size={23} aria-hidden="true" /></span><h3>Das bieten wir nicht an</h3></div>
              <ul>{workshop.excludedServices.map((service) => <li key={service}>{service}</li>)}</ul>
            </article>
          </div>
        </section>

        <VehicleList {...listings} />
        <BookingCalendar vehicles={listings.vehicles} />

        <section className="contact-section" id="kontakt" aria-labelledby="contact-title">
          <div className="container contact-grid">
            <div className="contact-heading">
              <h2 id="contact-title">Kontakt &amp; Öffnungszeiten</h2>
              <p>Sie möchten Ihr Fahrzeug vorführen? Stimmen Sie einen Termin telefonisch oder per E-Mail mit uns ab.</p>
              <p className="demo-note">Beispieldaten für die Vorschau</p>
            </div>
            <div className="contact-details">
              <address>
                <div><MapPin size={20} aria-hidden="true" /><span>{workshop.street}<br />{workshop.postalCode} {workshop.city}</span></div>
                <div><Phone size={20} aria-hidden="true" /><span>{workshop.phone}</span></div>
                <div><Mail size={20} aria-hidden="true" /><span><a href={'mailto:' + workshop.email}>{workshop.email}</a></span></div>
              </address>
              <div className="hours">
                <Clock3 size={20} aria-hidden="true" />
                <dl>{workshop.hours.map(({ days, times }) => <div key={days}><dt>{days}</dt><dd>{times}</dd></div>)}</dl>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>{workshop.name}</span>
          <a href="/admin">Werkstattzugang</a>
          <a href="#start">Nach oben <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </footer>
    </>
  )
}
