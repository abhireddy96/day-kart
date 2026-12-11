import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)

/**
 * Some Indian internet providers block or drop *.supabase.co, so on the live
 * site the app talks to Supabase through its own address (/sb, forwarded by
 * vercel.json). Local development still goes straight to Supabase.
 */
function apiUrl(direct: string): string {
  if (typeof window === 'undefined') return direct
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  return !local && direct.endsWith('.supabase.co') ? `${window.location.origin}/sb` : direct
}

const direct = (url ?? 'http://localhost').replace(/\/+$/, '')
// Keep the original session key so people stay signed in after the switch.
const storageKey = `sb-${new URL(direct).hostname.split('.')[0]}-auth-token`

export const supabase = createClient(apiUrl(direct), key ?? 'missing-key', { auth: { storageKey } })

/** Turns a Supabase/Postgres error into a message for the screen. */
export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message)
    if (msg.includes('Invalid login credentials')) return 'Wrong phone number or PIN.'
    if (msg.includes('User already registered')) return 'This phone number is already registered. Sign in instead.'
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed')) {
      return 'Could not reach Day Kart. Check your internet and try again.'
    }
    return msg
  }
  return 'Something went wrong. Please try again.'
}
