import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { errorMessage, supabase } from '../lib/supabase'
import { isValidPin, pinToPassword } from '../lib/util'

export default function ChangePin() {
  const { profile } = useAuth()
  const [current, setCurrent] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setDone(false)
    if (!isValidPin(current) || !isValidPin(pin)) return setError('PINs are 4 digits.')
    if (pin !== pin2) return setError('The two new PINs do not match.')
    if (pin === current) return setError('Choose a PIN different from the current one.')
    setBusy(true)
    try {
      const { data } = await supabase.auth.getUser()
      const email = data.user?.email
      if (!email) throw new Error('Please sign in again.')
      // Check the current PIN before changing it.
      const check = await supabase.auth.signInWithPassword({ email, password: pinToPassword(current) })
      if (check.error) throw new Error('Current PIN is wrong.')
      const { error } = await supabase.auth.updateUser({ password: pinToPassword(pin) })
      if (error) throw error
      setDone(true)
      setCurrent(''); setPin(''); setPin2('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page narrow">
      <h1>Change PIN</h1>
      <p className="muted">{profile?.name} · {profile?.phone}</p>
      <form className="card form" onSubmit={submit}>
        <label>
          Current PIN
          <input inputMode="numeric" type="password" maxLength={4} autoComplete="current-password"
            value={current} onChange={e => setCurrent(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          New PIN
          <input inputMode="numeric" type="password" maxLength={4} autoComplete="new-password"
            value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          Repeat new PIN
          <input inputMode="numeric" type="password" maxLength={4} autoComplete="new-password"
            value={pin2} onChange={e => setPin2(e.target.value.replace(/\D/g, ''))} />
        </label>
        {error && <p className="error">{error}</p>}
        {done && <p className="success">PIN changed. Use the new PIN next time you sign in.</p>}
        <button className="primary big" disabled={busy}>{busy ? 'Saving…' : 'Change PIN'}</button>
      </form>
    </main>
  )
}
