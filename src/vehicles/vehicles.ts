import { useEffect, useState } from 'react'
import { errorMessage, rpc } from '../calendar/supabase'

export type VehicleCard = {
  id: string
  revision: number
  title: string
  price: number
  first_registration: string | null
  mileage: number | null
  power_kw: number | null
  fuel: string | null
  transmission: string | null
  published: boolean
  cover: string | null
  photo_count: number
}

export type Vehicle = Omit<VehicleCard, 'photo_count'> & { description: string; photos: string[] }

export function useVehicles(manage = false) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ vehicles?: VehicleCard[]; error?: string }>({})
  useEffect(() => {
    let active = true
    rpc<VehicleCard[]>('workshop_vehicles', { p_manage: manage })
      .then((vehicles) => { if (active) setResult({ vehicles }) })
      .catch((reason: unknown) => { if (active) setResult({ error: errorMessage(reason) }) })
    return () => { active = false }
  }, [manage, revision])
  return { ...result, reload: () => setRevision((value) => value + 1) }
}

export const loadVehicle = (id: string, manage = false) =>
  rpc<Vehicle | null>('workshop_vehicle', { p_id: id, p_manage: manage })

const euros = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0 })
const numbers = new Intl.NumberFormat('de-DE')
export const priceLabel = (price: number) => euros.format(price)
export const distanceLabel = (mileage: number | null) => mileage === null ? null : numbers.format(mileage) + ' km'
export const registrationLabel = (date: string | null) => date && date.slice(5, 7) + '/' + date.slice(0, 4)
export const vehiclePath = (id: string) => '/fahrzeuge/' + id
export const jpegUrl = (base64: string) => 'data:image/jpeg;base64,' + base64
