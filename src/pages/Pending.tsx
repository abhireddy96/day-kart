import { useAuth } from '../lib/auth'

export default function Pending() {
  const { profile, refreshProfile, signOut } = useAuth()
  const blocked = profile?.status === 'blocked'
  return (
    <main className="page narrow">
      <h1 className="brand">Home Deliver</h1>
      <div className="card">
        {blocked ? (
          <>
            <h2>Account paused</h2>
            <p>Your account is not active right now. Please contact the vendor.</p>
          </>
        ) : (
          <>
            <h2>Almost there, {profile?.name}</h2>
            <p>
              The vendor needs to confirm your home ({profile?.block}-{profile?.flat}) once before you can order.
              This usually happens the same day.
            </p>
            <button className="primary big" onClick={() => refreshProfile()}>Check again</button>
          </>
        )}
      </div>
      <button className="link" onClick={() => signOut()}>Sign out</button>
    </main>
  )
}
