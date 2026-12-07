import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { errorMessage } from '../lib/supabase'
import { isValidPhone, isValidPin, normalisePhone } from '../lib/util'

export default function Login() {
  const { signIn, signUp } = useAuth()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [name, setName] = useState('')
  const [block, setBlock] = useState('')
  const [flat, setFlat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const p = normalisePhone(phone)
    if (!isValidPhone(p)) return setError('Enter a 10-digit mobile number.')
    if (!isValidPin(pin)) return setError('PIN must be 4 digits.')
    if (mode === 'signup') {
      if (pin !== pin2) return setError('The two PINs do not match.')
      if (!name.trim() || !block.trim() || !flat.trim()) return setError('Please fill in name, block and flat.')
    }
    setBusy(true)
    try {
      if (mode === 'signin') await signIn(p, pin)
      else await signUp({ phone: p, pin, name: name.trim(), block: block.trim().toUpperCase(), flat: flat.trim().toUpperCase() })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page narrow">
      <h1 className="brand">Home Deliver</h1>
      <p className="muted">Milk, bread and daily essentials, delivered to your door.</p>

      <div className="tabs">
        <button className={mode === 'signin' ? 'tab active' : 'tab'} onClick={() => setMode('signin')}>Sign in</button>
        <button className={mode === 'signup' ? 'tab active' : 'tab'} onClick={() => setMode('signup')}>New here</button>
      </div>

      <form onSubmit={submit} className="card form">
        <label>
          Mobile number
          <input inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="98xxxxxxxx" />
        </label>
        <label>
          4-digit PIN
          <input inputMode="numeric" type="password" maxLength={4} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} />
        </label>
        {mode === 'signup' && (
          <>
            <label>
              Repeat PIN
              <input inputMode="numeric" type="password" maxLength={4} value={pin2} onChange={e => setPin2(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label>
              Your name
              <input autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
            </label>
            <div className="row">
              <label>
                Block / tower
                <input value={block} onChange={e => setBlock(e.target.value)} placeholder="B" />
              </label>
              <label>
                Flat / villa no.
                <input value={flat} onChange={e => setFlat(e.target.value)} placeholder="204" />
              </label>
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary big" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>
        {mode === 'signin' && <p className="muted small">Forgot your PIN? Ask the vendor to reset it.</p>}
      </form>
    </main>
  )
}
