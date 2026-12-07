import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import { BasketIcon, BoxIcon, ClockIcon, KeyIcon, Logo, LogoutIcon, ReceiptIcon, SparkleIcon, TruckIcon, UsersIcon } from './components/Icons'
import Login from './pages/Login'
import Pending from './pages/Pending'
import OrderPage from './pages/Order'
import MyOrders from './pages/MyOrders'
import ChangePin from './pages/ChangePin'
import Runs from './pages/admin/Runs'
import Products from './pages/admin/Products'
import Slots from './pages/admin/Slots'
import VendorRequests from './pages/admin/Requests'
import Requests from './pages/Requests'
import Residents from './pages/admin/Residents'

interface Tab { to: string; label: string; icon: ReactNode; end?: boolean }

const residentTabs: Tab[] = [
  { to: '/', label: 'Order', icon: <BasketIcon />, end: true },
  { to: '/orders', label: 'My orders', icon: <ReceiptIcon /> },
  { to: '/requests', label: 'Request', icon: <SparkleIcon /> },
]
const vendorTabs: Tab[] = [
  { to: '/admin', label: 'Runs', icon: <TruckIcon />, end: true },
  { to: '/admin/residents', label: 'Residents', icon: <UsersIcon /> },
  { to: '/admin/products', label: 'Products', icon: <BoxIcon /> },
  { to: '/admin/requests', label: 'Requests', icon: <SparkleIcon /> },
  { to: '/admin/slots', label: 'Slots', icon: <ClockIcon /> },
]

function AccountMenu() {
  const { profile, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => setOpen(false), [location.pathname])
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const initials = (profile?.name ?? '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div className="account" ref={ref}>
      <button className="avatar" aria-label="Account" aria-expanded={open} onClick={() => setOpen(o => !o)}>{initials}</button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-head">
            <strong>{profile?.name}</strong>
            <span>{profile?.block}-{profile?.flat} · {profile?.phone}</span>
          </div>
          <button role="menuitem" onClick={() => navigate('/pin')}><KeyIcon width={18} height={18} /> Change PIN</button>
          <button role="menuitem" onClick={() => signOut()}><LogoutIcon width={18} height={18} /> Sign out</button>
        </div>
      )}
    </div>
  )
}

function Shell() {
  const { session, profile, loading } = useAuth()

  if (!isConfigured) {
    return (
      <main className="page narrow">
        <h1>Setup needed</h1>
        <p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>. See the README.</p>
      </main>
    )
  }
  if (loading) return <div className="splash"><Logo size={56} /></div>
  if (!session) return <Login />
  if (!profile) return <div className="splash"><Logo size={56} /><p className="muted">Setting up your account…</p></div>
  if (profile.status !== 'approved') return <Pending />

  const admin = profile.is_admin
  const tabs = admin ? vendorTabs : residentTabs
  return (
    <div className={admin ? 'app vendor' : 'app'}>
      <header className="appbar">
        <div className="brand-row">
          <Logo size={30} />
          <span className="brand-name">FreshDrop</span>
          {admin && <span className="role-chip">Vendor</span>}
        </div>
        <AccountMenu />
      </header>

      <Routes>
        {admin ? (
          <>
            <Route path="/admin" element={<Runs />} />
            <Route path="/admin/residents" element={<Residents />} />
            <Route path="/admin/products" element={<Products />} />
            <Route path="/admin/slots" element={<Slots />} />
            <Route path="/admin/requests" element={<VendorRequests />} />
            <Route path="/pin" element={<ChangePin />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </>
        ) : (
          <>
            <Route path="/" element={<OrderPage />} />
            <Route path="/orders" element={<MyOrders />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/pin" element={<ChangePin />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Routes>

      <nav className="tabbar" aria-label="Main">
        {tabs.map(t => (
          <NavLink key={t.to} to={t.to} end={t.end}>
            {t.icon}
            <span>{t.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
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
