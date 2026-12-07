import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing-key')

/** Turns a Supabase/Postgres error into a message for the screen. */
export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message)
    if (msg.includes('Invalid login credentials')) return 'Wrong phone number or PIN.'
    if (msg.includes('User already registered')) return 'This phone number is already registered. Sign in instead.'
    return msg
  }
  return 'Something went wrong. Please try again.'
}
