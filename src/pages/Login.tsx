import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { errorMessage } from '../lib/supabase'
import { isValidPhone, isValidPin, normalisePhone } from '../lib/util'
import { Logo } from '../components/Icons'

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
    <div className="auth">
      <section className="hero">
        <Logo size={56} />
        <h1>Home Deliver</h1>
        <p>Fresh Nandini milk, curd, paneer and ghee from your local dealer, delivered to your door every morning and evening.</p>
        <ul className="hero-points">
          <li><span>🌙</span>Order by 10 PM</li>
          <li><span>🥛</span>At your door by 7:30 AM</li>
          <li><span>💵</span>Pay cash or UPI</li>
        </ul>
      </section>

      <main className="auth-card">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'tab active' : 'tab'} onClick={() => { setMode('signin'); setError('') }}>Sign in</button>
          <button role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'tab active' : 'tab'} onClick={() => { setMode('signup'); setError('') }}>New here</button>
        </div>

        <form onSubmit={submit} className="form">
          <label>
            Mobile number
            <div className="input-prefix">
              <span>+91</span>
              <input inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="98xxxxxxxx" />
            </div>
          </label>
          <label>
            4-digit PIN
            <input className="pin-input" inputMode="numeric" type="password" maxLength={4} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
          </label>
          {mode === 'signup' && (
            <>
              <label>
                Repeat PIN
                <input className="pin-input" inputMode="numeric" type="password" maxLength={4} value={pin2} onChange={e => setPin2(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
              </label>
              <label>
                Your name
                <input autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="Asha Rao" />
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
          <p className="muted small center">
            {mode === 'signin' ? 'Forgot your PIN? Ask the vendor to reset it.' : 'The vendor confirms each new home once before your first order.'}
          </p>
        </form>
      </main>
    </div>
  )
}
