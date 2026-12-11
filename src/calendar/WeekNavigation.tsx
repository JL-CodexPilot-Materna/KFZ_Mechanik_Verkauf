import { ChevronLeft, ChevronRight } from 'lucide-react'
import { shiftDay, weekLabel } from './dates'

type Props = {
  week: string
  onChange: (week: string) => void
  min?: string
  max?: string
}

export function WeekNavigation({ week, onChange, min, max }: Props) {
  const previous = shiftDay(week, -7)
  const next = shiftDay(week, 7)
  return (
    <div className="week-navigation">
      <button type="button" className="icon-button" aria-label="Vorherige Woche" disabled={min !== undefined && previous < min} onClick={() => onChange(previous)}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <strong aria-live="polite">{weekLabel(week)}</strong>
      <button type="button" className="icon-button" aria-label="Nächste Woche" disabled={max !== undefined && next > max} onClick={() => onChange(next)}>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </div>
  )
}
