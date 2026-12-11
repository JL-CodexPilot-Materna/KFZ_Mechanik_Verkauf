import { createClient } from '@supabase/supabase-js'

declare global {
  interface Window {
    kfzRuntime?: { supabaseAnonKey: string }
  }
}

const localKey = window.kfzRuntime?.supabaseAnonKey
const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const supabase = localKey
  ? createClient(window.location.origin, localKey)
  : url && key?.startsWith('sb_publishable_') && !key.includes('YOUR_KEY')
    ? createClient(url, key)
    : null

const configurationMessage = 'Die Verbindung zur Werkstatt-Datenbank ist noch nicht eingerichtet.'

export class CalendarError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
  }
}

export async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error(configurationMessage)
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    const message = ['22023', '42501', 'P0002'].includes(error.code)
      ? error.message
      : 'Die Anfrage konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.'
    throw new CalendarError(message, error.code)
  }
  return data as T
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Ein unerwarteter Fehler ist aufgetreten.'
}
