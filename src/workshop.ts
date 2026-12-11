export const workshop = {
  name: 'Werkstatt Mitte',
  city: 'Musterstadt',
  street: 'Musterstraße 12',
  postalCode: '12345',
  email: 'kontakt@werkstatt-mitte.example',
  phone: '01234 000000',
  hours: [
    { days: 'Montag bis Freitag', times: '08:00–12:00 und 13:00–17:00 Uhr' },
    { days: 'Samstag und Sonntag', times: 'Geschlossen' },
  ],
  services: [
    'Karosseriereparaturen',
    'Wartung und Inspektion',
    'Fehlersuche und Fahrzeugdiagnose',
  ],
  excludedServices: [
    'Lackschäden und Lackierarbeiten',
    'Nachrüstung von Tuningteilen',
  ],
}
