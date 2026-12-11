import type { Appointment } from './calendar-model'

type Props = {
  entry?: Pick<Appointment, 'customer_name' | 'email' | 'phone'>
  requireContact: boolean
}

export function ContactFields({ entry, requireContact }: Props) {
  return <>
    <label>Name<input name="name" autoComplete="section-customer name" required minLength={2} maxLength={100} defaultValue={entry?.customer_name} /></label>
    <div className="form-columns">
      <label>E-Mail-Adresse<input name="email" type="email" autoComplete="section-customer email" required={requireContact} maxLength={254} defaultValue={entry?.email ?? ''} /></label>
      <label>Telefonnummer<input name="phone" type="tel" autoComplete="section-customer tel" required={requireContact} maxLength={40} defaultValue={entry?.phone ?? ''} /></label>
    </div>
  </>
}
