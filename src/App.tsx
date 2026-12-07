import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Login from './pages/Login'
import Pending from './pages/Pending'
import OrderPage from './pages/Order'
import MyOrders from './pages/MyOrders'
import Runs from './pages/admin/Runs'
import Products from './pages/admin/Products'
import Slots from './pages/admin/Slots'
import Residents from './pages/admin/Residents'
import ChangePin from './pages/ChangePin'

function Shell() {
  const { session, profile, loading, signOut } = useAuth()

  if (!isConfigured) {
    return (
      <main className="page narrow">
        <h1>Setup needed</h1>
        <p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>. See the README.</p>
      </main>
    )
  }
  if (loading) return <main className="page narrow"><p className="muted">Loading…</p></main>
  if (!session) return <Login />
  if (!profile) return <main className="page narrow"><p className="muted">Setting up your account…</p></main>
  if (profile.status !== 'approved') return <Pending />

  const admin = profile.is_admin
  return (
    <>
      <nav className="topnav">
        {admin ? (
          <>
            <NavLink to="/admin" end>Runs</NavLink>
            <NavLink to="/admin/residents">Residents</NavLink>
            <NavLink to="/admin/products">Products</NavLink>
            <NavLink to="/admin/slots">Slots</NavLink>
          </>
        ) : (
          <>
            <NavLink to="/" end>Order</NavLink>
            <NavLink to="/orders">My orders</NavLink>
          </>
        )}
        <NavLink to="/pin" className="small-link">PIN</NavLink>
        <button className="link" onClick={() => signOut()}>Sign out</button>
      </nav>
      <Routes>
        {admin ? (
          <>
            <Route path="/admin" element={<Runs />} />
            <Route path="/admin/residents" element={<Residents />} />
            <Route path="/admin/products" element={<Products />} />
            <Route path="/admin/slots" element={<Slots />} />
            <Route path="/pin" element={<ChangePin />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </>
        ) : (
          <>
            <Route path="/" element={<OrderPage />} />
            <Route path="/orders" element={<MyOrders />} />
            <Route path="/pin" element={<ChangePin />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </BrowserRouter>
  )
}
