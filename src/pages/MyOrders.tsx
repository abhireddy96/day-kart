import { useCallback, useEffect, useState } from 'react'
import { errorMessage, supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Order, PaymentSettings, Product, Slot } from '../lib/types'
import { productLabel, formatDay, formatRupees, upiAppLink, upiLink, UPI_APPS } from '../lib/util'

interface PayBatch { orderIds: number[]; amountPaise: number }
const platform: 'android' | 'ios' | 'other' =
  /android/i.test(navigator.userAgent) ? 'android'
    : /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios'
      : 'other'
const batchKey = (userId: string) => `daykart:upi-batch:${userId}`

function readBatch(userId: string): PayBatch | null {
  try {
    const b = JSON.parse(localStorage.getItem(batchKey(userId)) ?? 'null') as PayBatch | null
    return b && Array.isArray(b.orderIds) && b.orderIds.length > 0 && b.amountPaise > 0 ? b : null
  } catch { return null }
}

function saveBatch(userId: string, batch: PayBatch | null) {
  try {
    if (batch) localStorage.setItem(batchKey(userId), JSON.stringify(batch))
    else localStorage.removeItem(batchKey(userId))
  } catch { /* storage blocked: falls back to the balance on screen */ }
}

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

  // Upcoming orders can be paid in advance; cancelled ones are not loaded.
  const due = orders.filter(o => (o.status === 'delivered' || o.status === 'placed') && !o.paid)
  const unpaid = due.reduce((a, o) => a + o.total_paise, 0)
  // The orders this payment is for, fixed at the moment the amount is shown.
  const open = due.filter(o => !o.upi_payment_id)
  const current: PayBatch = { orderIds: open.map(o => o.id).sort((a, b) => a - b), amountPaise: open.reduce((a, o) => a + o.total_paise, 0) }
  const toPay = current.amountPaise
  const checking = unpaid - toPay
  // If they already opened their UPI app for a batch, "I've paid" is for that
  // batch, even if the app reloaded or the balance changed since.
  // A saved batch whose orders were since paid or claimed is stale; drop it.
  const saved = profile ? readBatch(profile.id) : null
  const openIds = new Set(current.orderIds)
  const started = saved && saved.orderIds.every(id => openIds.has(id)) ? saved : null
  const payLink = upi?.upi_id && toPay > 0
    ? upiLink({ upiId: upi.upi_id, payeeName: upi.payee_name, amountPaise: toPay,
        note: `Day Kart ${profile ? `${profile.block}-${profile.flat}` : ''}` })
    : null

  function startPay() {
    if (profile) saveBatch(profile.id, current)
  }

  async function claimPaid() {
    const batch = started ?? current
    if (!window.confirm(`Did ${formatRupees(batch.amountPaise)} go through in your UPI app? The vendor will check and confirm.`)) return
    setError('')
    const { error } = await supabase.rpc('claim_upi_payment', { p_order_ids: batch.orderIds, p_amount_paise: batch.amountPaise })
    if (error) setError(errorMessage(error))
    else if (profile) saveBatch(profile.id, null)
    await load()
  }

  function forgetStarted() {
    if (profile) saveBatch(profile.id, null)
    void load()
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
          <p className="pay-title">Pay {formatRupees(toPay)} with</p>
          {platform !== 'other' && (
            <div className="upi-apps">
              {UPI_APPS.map(a => (
                <a key={a.id} className="button upi-app" href={upiAppLink(payLink, a.id, platform)} onClick={startPay}>{a.name}</a>
              ))}
            </div>
          )}
          <a className={platform === 'other' ? 'button primary big' : 'button secondary'} href={payLink} onClick={startPay}>📱 {platform === 'other' ? `Pay ${formatRupees(toPay)} with UPI app` : 'Other UPI app'}</a>
          <p className="muted small">
            No UPI app on this device? Pay to{' '}
            <button type="button" className="link" onClick={copyUpiId}>{upi?.upi_id}</button>
            {copied ? ' (copied)' : ''}.
          </p>
          <button className="secondary" onClick={claimPaid}>✅ I've paid {formatRupees((started ?? current).amountPaise)}</button>
          {started && started.amountPaise !== current.amountPaise && (
            <p className="muted small">
              Your balance changed after you opened your UPI app. If you didn't pay {formatRupees(started.amountPaise)},{' '}
              <button type="button" className="link" onClick={forgetStarted}>start again</button>.
            </p>
          )}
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
                {o.status === 'placed' ? (o.paid ? 'Upcoming · Paid' : o.upi_payment_id ? 'Upcoming · Paid · checking' : 'Upcoming') : o.paid ? `Paid · ${o.payment_method?.toUpperCase()}` : o.upi_payment_id ? 'Paid · checking' : 'Unpaid'}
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
