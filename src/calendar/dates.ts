const timeZone = 'Europe/Berlin'
const dayFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
})
const timeFormatter = new Intl.DateTimeFormat('de-DE', {
  timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const shortDayFormatter = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit',
})
const longDayFormatter = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
})
const rangeFormatter = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
})

const utcDate = (day: string) => new Date(day + 'T00:00:00Z')

export function berlinDay(instant: string | Date = new Date()) {
  return dayFormatter.format(new Date(instant))
}

export function berlinTime(instant: string) {
  return timeFormatter.format(new Date(instant))
}

export function berlinInput(instant: string) {
  return berlinDay(instant) + 'T' + berlinTime(instant)
}

export function shiftDay(day: string, days: number) {
  const date = utcDate(day)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function weekStart(day: string) {
  return shiftDay(day, -(utcDate(day).getUTCDay() + 6) % 7)
}

export function dayLabel(day: string, short = false) {
  return (short ? shortDayFormatter : longDayFormatter).format(utcDate(day))
}

export function weekLabel(day: string) {
  return rangeFormatter.formatRange(utcDate(day), utcDate(shiftDay(day, 6)))
}

export function appointmentLabel(instant: string) {
  return dayLabel(berlinDay(instant)) + ', ' + berlinTime(instant) + ' Uhr'
}
