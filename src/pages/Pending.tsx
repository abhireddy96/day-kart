import { useAuth } from '../lib/auth'
import { Logo } from '../components/Icons'

export default function Pending() {
  const { profile, refreshProfile, signOut } = useAuth()
  const blocked = profile?.status === 'blocked'
  return (
    <div className="auth">
      <section className="hero compact">
        <Logo size={48} />
        <h1>Home Deliver</h1>
      </section>
      <main className="auth-card center">
        <div className="status-emoji">{blocked ? '⏸️' : '⏳'}</div>
        {blocked ? (
          <>
            <h2>Account paused</h2>
            <p className="muted">Your account is not active right now. Please contact the vendor.</p>
          </>
        ) : (
          <>
            <h2>Almost there, {profile?.name?.split(' ')[0]}</h2>
            <p className="muted">
              The vendor needs to confirm your home <strong>{profile?.block}-{profile?.flat}</strong> once before you can order.
              This usually happens the same day.
            </p>
            <button className="primary big" onClick={() => refreshProfile()}>Check again</button>
          </>
        )}
        <button className="link" onClick={() => signOut()}>Sign out</button>
      </main>
    </div>
  )
}
