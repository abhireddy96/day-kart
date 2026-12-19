import { useCallback, useEffect, useState } from 'react'
import { errorMessage, supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Order, PaymentSettings, Product, Slot } from '../lib/types'
import { productLabel, formatDay, formatRupees, upiLink } from '../lib/util'

export default function MyOrders() {
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Map<number, Product>>(new Map())
  const [slots, setSlots] = useState<Map<number, Slot>>(new Map())
  const [loading, setLoading] = useState(true)
  const [upi, setUpi] = useState<PaymentSettings | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const { profile } = useAuth()

  const load = useCallback(async () => {
    const [o, p, s, u] = await Promise.all([
      supabase.from('orders').select('*, order_items(*)').neq('status', 'cancelled')
        .order('delivery_date', { ascending: false }).limit(60),
      supabase.from('products').select('*'),
      supabase.from('slots').select('*'),
      supabase.from('payment_settings').select('*').maybeSingle(),
    ])
    setOrders((o.data ?? []) as Order[])
    setProducts(new Map(((p.data ?? []) as Product[]).map(x => [x.id, x])))
    setSlots(new Map(((s.data ?? []) as Slot[]).map(x => [x.id, x])))
    setUpi((u.data ?? null) as PaymentSettings | null)
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const due = orders.filter(o => o.status === 'delivered' && !o.paid)
  const unpaid = due.reduce((a, o) => a + o.total_paise, 0)
  const toPay = due.filter(o => !o.upi_claimed_at).reduce((a, o) => a + o.total_paise, 0)
  const checking = unpaid - toPay
  const payLink = upi?.upi_id && toPay > 0
    ? upiLink({ upiId: upi.upi_id, payeeName: upi.payee_name, amountPaise: toPay,
        note: `Day Kart ${profile ? `${profile.block}-${profile.flat}` : ''}` })
    : null

  async function claimPaid() {
    if (!window.confirm(`Did ${formatRupees(toPay)} go through in your UPI app? The vendor will check and confirm.`)) return
    setError('')
    const { error } = await supabase.rpc('claim_upi_payment')
    if (error) setError(errorMessage(error))
    await load()
  }

  async function copyUpiId() {
    if (!upi?.upi_id) return
    try { await navigator.clipboard.writeText(upi.upi_id); setCopied(true) } catch { /* not allowed; ID is shown */ }
  }

  if (loading) return <main className="page"><p className="muted">Loading…</p></main>

  return (
    <main className="page">
      <h1>My orders</h1>
      <div className={unpaid > 0 ? 'balance due' : 'balance'}>
        <div>
          <span>{toPay > 0 ? 'To pay the vendor' : checking > 0 ? 'Vendor is checking your UPI payment' : 'All paid up'}</span>
          <strong>{formatRupees(toPay > 0 ? toPay : checking)}</strong>
        </div>
        <span className="balance-emoji" aria-hidden="true">{toPay > 0 ? '🧾' : checking > 0 ? '⏳' : '✅'}</span>
      </div>
      {error && <p className="error">{error}</p>}
      {payLink && (
        <div className="card upi-pay">
          <a className="button primary big" href={payLink}>📱 Pay {formatRupees(toPay)} with UPI app</a>
          <p className="muted small">
            Opens GPay, PhonePe, Paytm or any UPI app. No UPI app on this device? Pay to{' '}
            <button type="button" className="link" onClick={copyUpiId}>{upi?.upi_id}</button>
            {copied ? ' (copied)' : ''}.
          </p>
          <button className="secondary" onClick={claimPaid}>✅ I've paid</button>
          {checking > 0 && <p className="muted small">{formatRupees(checking)} more is already waiting for the vendor to confirm.</p>}
        </div>
      )}
      {orders.length === 0 && <div className="empty"><div className="status-emoji">🛒</div><p>No orders yet. Your first one is a tap away.</p></div>}
      <ul className="order-list">
        {orders.map(o => (
          <li key={o.id} className="card">
            <div className="order-head">
              <strong>{formatDay(o.delivery_date)} · {slots.get(o.slot_id)?.name}</strong>
              <span className={`status ${o.status}${o.paid ? ' paid' : ''}`}>
                {o.status === 'placed' ? 'Upcoming' : o.paid ? `Paid · ${o.payment_method?.toUpperCase()}` : o.upi_claimed_at ? 'Paid · checking' : 'Unpaid'}
              </span>
            </div>
            <ul className="items">
              {o.order_items.map(i => (
                <li key={i.product_id}>
                  <span>{i.quantity} × {productLabel(products.get(i.product_id))}</span>
                  <span className="muted">{formatRupees(i.quantity * i.price_paise)}</span>
                </li>
              ))}
            </ul>
            {o.note && <p className="delivery-note">📝 {o.note}</p>}
            <div className="order-total"><span>Total</span><span>{formatRupees(o.total_paise)}</span></div>
          </li>
        ))}
      </ul>
    </main>
  )
}
