import { useRef, useState, type TouchEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { errorMessage } from '../calendar/supabase'
import { jpegUrl, loadVehicle, vehiclePath, type VehicleCard } from './vehicles'

export function VehicleCardGallery({ car }: { car: VehicleCard }) {
  const [photos, setPhotos] = useState<string[]>()
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const count = photos?.length ?? car.photo_count
  const current = photos?.[index] ?? car.cover

  async function advance(direction: number) {
    if (loading || count < 2) return
    let images = photos
    if (!images) {
      setLoading(true)
      setError('')
      try {
        const detail = await loadVehicle(car.id)
        if (!detail) throw new Error('Dieses Fahrzeug wird nicht mehr angeboten.')
        images = detail.photos
        setPhotos(images)
      } catch (reason) {
        setError(errorMessage(reason))
        return
      } finally {
        setLoading(false)
      }
    }
    const length = images.length
    if (length > 0) setIndex((previous) => (previous + direction + length) % length)
  }

  function finishSwipe(event: TouchEvent<HTMLAnchorElement>) {
    const start = touchStart.current
    touchStart.current = null
    if (!start || count < 2 || event.changedTouches.length !== 1) return
    const end = event.changedTouches[0]
    const dx = end.clientX - start.x
    if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(end.clientY - start.y)) return
    event.preventDefault()
    void advance(dx < 0 ? 1 : -1)
  }

  if (!current) return null
  return <div className="card-gallery" role="group" aria-label={'Fotos von ' + car.title} aria-busy={loading}>
    <a className="card-gallery-link" href={vehiclePath(car.id)}
      onTouchStart={(event) => {
        const point = event.touches[0]
        touchStart.current = event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null
      }}
      onTouchCancel={() => { touchStart.current = null }} onTouchEnd={finishSwipe}>
      <img src={jpegUrl(current)} alt={car.title + ', Foto ' + (index + 1) + ' von ' + count} loading="lazy" />
    </a>
    {count > 1 && <>
      <button className="photo-arrow previous" type="button" aria-label="Vorheriges Foto" aria-disabled={loading}
        onClick={() => advance(-1)}><ChevronLeft aria-hidden="true" /></button>
      <button className="photo-arrow next" type="button" aria-label="Nächstes Foto" aria-disabled={loading}
        onClick={() => advance(1)}><ChevronRight aria-hidden="true" /></button>
    </>}
    {error && <p className="gallery-error" role="alert">{error}</p>}
  </div>
}
