export const appointmentKinds = {
  repair_inspection: 'Eigenes Fahrzeug vorführen',
  vehicle_viewing: 'Inseriertes Fahrzeug besichtigen',
}

export const appointmentSources = {
  online: 'Online',
  phone: 'Telefon',
  email: 'E-Mail',
}

export const weekdays = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

export type AppointmentKind = keyof typeof appointmentKinds
export type AppointmentSource = keyof typeof appointmentSources

export type BookingHours = {
  id: string
  weekday: number
  opens_at: string
  closes_at: string
}

export type Block = {
  id: string
  starts_at: string
  ends_at: string
  reason: string
}

export type Appointment = {
  id: string
  starts_at: string
  ends_at: string
  kind: AppointmentKind
  source: AppointmentSource
  customer_name: string
  email: string | null
  phone: string | null
  vehicle: string
  notes: string
}

export type Schedule = {
  hours: BookingHours[]
  blocks: Block[]
  appointments: Appointment[]
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim()
