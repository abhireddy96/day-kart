import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Profile } from './types'
import { phoneToEmail, pinToPassword } from './util'

interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  signIn: (phone: string, pin: string) => Promise<void>
  signUp: (details: { phone: string; pin: string; name: string; block: string; flat: string; communityId: number | null }) => Promise<void>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      return
    }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    setProfile(data as Profile | null)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadProfile(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      // Defer so we don't call Supabase inside its own callback.
      setTimeout(() => { void loadProfile(s) }, 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const value: AuthState = {
    session,
    profile,
    loading,
    async signIn(phone, pin) {
      const { error } = await supabase.auth.signInWithPassword({
        email: phoneToEmail(phone), password: pinToPassword(pin),
      })
      if (error) throw error
    },
    async signUp({ phone, pin, name, block, flat, communityId }) {
      const { data, error } = await supabase.auth.signUp({
        email: phoneToEmail(phone),
        password: pinToPassword(pin),
        options: { data: { phone, name, block, flat, community_id: communityId } },
      })
      if (error) throw error
      if (!data.session) {
        throw new Error('Sign-up needs "Confirm email" turned off in Supabase. See the setup guide.')
      }
    },
    async signOut() {
      await supabase.auth.signOut()
    },
    async refreshProfile() {
      await loadProfile(session)
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
