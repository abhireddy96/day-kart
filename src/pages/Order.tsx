import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { errorMessage, supabase } from '../lib/supabase'
import type { Order, Product, Slot, SlotClosure } from '../lib/types'
import { productEmoji, RepeatIcon, ClockIcon } from '../components/Icons'
import { formatCutoff, formatDay, formatRupees, formatTime, openSlotOptions, todayIST } from '../lib/util'

type Quantities = Record<number, number>

export default function OrderPage() {
  const { profile } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [slots, setSlots] = useState<Slot[]>([])
  const [closures, setClosures] = useState<SlotClosure[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [selected, setSelected] = useState<string>('')
  const [qty, setQty] = useState<Quantities>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [now, setNow] = useState(() => new Date())

  const load = useCallback(async () => {
    const today = todayIST()
    const [p, s, c, o] = await Promise.all([
      supabase.from('products').select('*').eq('active', true).order('sort_order').order('name'),
      supabase.from('slots').select('*').eq('active', true).order('sort_order'),
      supabase.from('slot_closures').select('*').gte('delivery_date', today),
      supabase.from('orders').select('*, order_items(*)').order('delivery_date', { ascending: false }).limit(30),
    ])
    setProducts((p.data ?? []) as Product[])
    setSlots((s.data ?? []) as Slot[])
    setClosures((c.data ?? []) as SlotClosure[])
    setOrders((o.data ?? []) as Order[])
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])
  // Refresh the clock every 30 s so closed slots disappear on their own.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])

  const options = useMemo(() => openSlotOptions(slots, closures, now), [slots, closures, now])
  const current = options.find(o => o.key === selected) ?? options[0]
  const existing = current
    ? orders.find(o => o.slot_id === current.slot.id && o.delivery_date === current.date && o.status !== 'cancelled')
    : undefined

  // When the slot changes, show what is already ordered for it.
  useEffect(() => {
    if (!current) return
    const q: Quantities = {}
    for (const item of existing?.order_items ?? []) q[item.product_id] = item.quantity
    setQty(q)
    setMessage(null)
  }, [current?.key, existing?.id, existing?.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps

  const lastOrder = orders.find(o => o.status !== 'cancelled' && o.order_items.length > 0)
  const total = products.reduce((sum, p) => sum + (qty[p.id] ?? 0) * p.price_paise, 0)
  const itemCount = Object.values(qty).reduce((a, b) => a + b, 0)

  function change(productId: number, delta: number) {
    setQty(q => ({ ...q, [productId]: Math.max(0, Math.min(50, (q[productId] ?? 0) + delta)) }))
    setMessage(null)
  }

  function repeatLast() {
    if (!lastOrder) return
    const available = new Set(products.map(p => p.id))
    const q: Quantities = {}
    for (const item of lastOrder.order_items) if (available.has(item.product_id)) q[item.product_id] = item.quantity
    setQty(q)
    setMessage(null)
  }

  async function save(items: Quantities) {
    if (!current) return
    setSaving(true)
    setMessage(null)
    const payload = Object.entries(items)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({ product_id: Number(id), quantity: n }))
    const { error } = await supabase.rpc('place_order', {
      p_slot_id: current.slot.id, p_date: current.date, p_items: payload,
    })
    setSaving(false)
    if (error) {
      setMessage({ kind: 'error', text: errorMessage(error) })
    } else {
      setMessage({
        kind: 'ok',
        text: payload.length === 0
          ? 'Order cancelled.'
          : `Order saved for ${formatDay(current.date).toLowerCase()} ${current.slot.name.toLowerCase()}. You can change it until ${formatCutoff(current.cutoff)}.`,
      })
      await load()
    }
  }

  if (loading) return <main className="page"><p className="muted">Loading…</p></main>

  return (
    <main className="page">
      <header className="greeting">
        <p className="eyebrow">Delivering to {profile?.block}-{profile?.flat}</p>
        <h1>Hi {profile?.name?.split(' ')[0]}, what do you need?</h1>
      </header>

      {options.length === 0 ? (
        <div className="empty"><div className="status-emoji">🌤️</div><p>No delivery slots are open right now. Please check back later.</p></div>
      ) : (
        <>
          <section className="slot-picker" aria-label="Delivery slot">
            {options.map(o => {
              const hasOrder = orders.some(x => x.slot_id === o.slot.id && x.delivery_date === o.date && x.status === 'placed')
              return (
                <button key={o.key} className={o.key === current?.key ? 'slot active' : 'slot'} onClick={() => setSelected(o.key)}>
                  <span className="slot-day">{formatDay(o.date)}</span>
                  <strong>{o.slot.name}</strong>
                  <span className="slot-time">{formatTime(o.slot.delivery_start)}–{formatTime(o.slot.delivery_end)}</span>
                  {hasOrder && <span className="badge">Ordered</span>}
                </button>
              )
            })}
          </section>

          {current && (
            <p className="cutoff"><ClockIcon width={18} height={18} /> Order or change by <strong>{formatCutoff(current.cutoff, now)}</strong></p>
          )}

          {lastOrder && !existing && itemCount === 0 && (
            <button className="repeat" onClick={repeatLast}><RepeatIcon width={18} height={18} /> Repeat my last order</button>
          )}

          <ul className="products">
            {products.map(p => (
              <li key={p.id} className={qty[p.id] ? 'product selected' : 'product'}>
                {p.image_url ? <img src={p.image_url} alt="" loading="lazy" /> : <div className="img-placeholder" aria-hidden="true">{productEmoji(p.name)}</div>}
                <div className="info">
                  <strong>{p.name}</strong>
                  <span className="muted">{p.unit}</span>
                  <span className="price">{formatRupees(p.price_paise)}</span>
                </div>
                {qty[p.id] ? (
                  <div className="stepper">
                    <button aria-label={`Less ${p.name}`} onClick={() => change(p.id, -1)}>−</button>
                    <span>{qty[p.id]}</span>
                    <button aria-label={`More ${p.name}`} onClick={() => change(p.id, 1)}>+</button>
                  </div>
                ) : (
                  <button className="add" onClick={() => change(p.id, 1)} aria-label={`Add ${p.name}`}>Add</button>
                )}
              </li>
            ))}
          </ul>

          <div className="checkout">
            {message && <p className={message.kind === 'ok' ? 'success' : 'error'}>{message.text}</p>}
            {(itemCount > 0 || existing) && <div className="checkout-row">
              <div className="total">
                <span className="muted small">{itemCount} {itemCount === 1 ? 'item' : 'items'} · pay on delivery</span>
                <strong>{formatRupees(total)}</strong>
              </div>
              <button className="primary big" disabled={saving || (itemCount === 0 && !existing)} onClick={() => save(qty)}>
                {saving ? 'Saving…' : existing ? (itemCount === 0 ? 'Cancel order' : 'Update order') : 'Place order'}
              </button>
            </div>}
          </div>
        </>
      )}
    </main>
  )
}
