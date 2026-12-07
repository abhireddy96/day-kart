import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Order, Product, Slot } from '../lib/types'
import { productLabel, formatDay, formatRupees } from '../lib/util'

export default function MyOrders() {
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Map<number, Product>>(new Map())
  const [slots, setSlots] = useState<Map<number, Slot>>(new Map())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    void (async () => {
      const [o, p, s] = await Promise.all([
        supabase.from('orders').select('*, order_items(*)').neq('status', 'cancelled')
          .order('delivery_date', { ascending: false }).limit(60),
        supabase.from('products').select('*'),
        supabase.from('slots').select('*'),
      ])
      setOrders((o.data ?? []) as Order[])
      setProducts(new Map(((p.data ?? []) as Product[]).map(x => [x.id, x])))
      setSlots(new Map(((s.data ?? []) as Slot[]).map(x => [x.id, x])))
      setLoading(false)
    })()
  }, [])

  const unpaid = orders.filter(o => o.status === 'delivered' && !o.paid).reduce((a, o) => a + o.total_paise, 0)

  if (loading) return <main className="page"><p className="muted">Loading…</p></main>

  return (
    <main className="page">
      <h1>My orders</h1>
      <div className={unpaid > 0 ? 'balance due' : 'balance'}>
        <div>
          <span>{unpaid > 0 ? 'To pay the vendor' : 'All paid up'}</span>
          <strong>{formatRupees(unpaid)}</strong>
        </div>
        <span className="balance-emoji" aria-hidden="true">{unpaid > 0 ? '🧾' : '✅'}</span>
      </div>
      {orders.length === 0 && <div className="empty"><div className="status-emoji">🛒</div><p>No orders yet. Your first one is a tap away.</p></div>}
      <ul className="order-list">
        {orders.map(o => (
          <li key={o.id} className="card">
            <div className="order-head">
              <strong>{formatDay(o.delivery_date)} · {slots.get(o.slot_id)?.name}</strong>
              <span className={`status ${o.status}${o.paid ? ' paid' : ''}`}>
                {o.status === 'placed' ? 'Upcoming' : o.paid ? `Paid · ${o.payment_method?.toUpperCase()}` : 'Unpaid'}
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
