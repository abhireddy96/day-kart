import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { errorMessage, supabase } from '../lib/supabase'
import type { Order, Product, Slot, SlotClosure } from '../lib/types'
import { productEmoji, RepeatIcon, ClockIcon } from '../components/Icons'
import { formatCutoff, formatDay, formatRupees, formatTime, groupProducts, openSlotOptions, todayIST } from '../lib/util'

type Quantities = Record<number, number>

export default function OrderPage() {
  const { profile, refreshProfile } = useAuth()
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
  const [category, setCategory] = useState('All')
  const [note, setNote] = useState('')
  const [always, setAlways] = useState(false)
  const [communityName, setCommunityName] = useState('')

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

  useEffect(() => {
    if (!profile?.community_id) return
    void supabase.from('communities').select('name').eq('id', profile.community_id).maybeSingle()
      .then(({ data }) => setCommunityName((data as { name: string } | null)?.name ?? ''))
  }, [profile?.community_id])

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
  // Paid (or waiting for the vendor to confirm a UPI payment): only the vendor can change it.
  const locked = !!existing && (existing.paid || existing.upi_payment_id != null)

  // When the slot changes, show what is already ordered for it.
  useEffect(() => {
    if (!current) return
    const q: Quantities = {}
    for (const item of existing?.order_items ?? []) q[item.product_id] = item.quantity
    setQty(q)
    setNote(existing?.note ?? '')
    setMessage(null)
  }, [current?.key, existing?.id, existing?.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => groupProducts(products), [products])
  const shownGroups = category === 'All' ? groups : groups.filter(g => g.category === category)

  const lastOrder = orders.find(o => o.status !== 'cancelled' && o.order_items.length > 0)
  const total = products.reduce((sum, p) => sum + (qty[p.id] ?? 0) * p.price_paise, 0)
  const itemCount = Object.values(qty).reduce((a, b) => a + b, 0)
  // Nothing changed since the order was saved: the next step is paying for it.
  const unchanged = !!existing && !always && (existing.note ?? '') === note.trim() &&
    products.every(p => (qty[p.id] ?? 0) === (existing.order_items.find(i => i.product_id === p.id)?.quantity ?? 0))
  const navigate = useNavigate()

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
    if (always && profile) {
      const { error: noteError } = await supabase.from('profiles')
        .update({ delivery_note: note.trim() || null }).eq('id', profile.id)
      if (noteError) {
        setSaving(false)
        return setMessage({ kind: 'error', text: errorMessage(noteError) })
      }
      await refreshProfile()
    }
    const { error } = await supabase.rpc('place_order', {
      p_slot_id: current.slot.id, p_date: current.date, p_items: payload,
      p_note: always ? null : note.trim() || null,
    })
    setSaving(false)
    if (error) {
      setMessage({ kind: 'error', text: errorMessage(error) })
    } else {
      setMessage({
        kind: 'ok',
        text: payload.length === 0
          ? 'Order cancelled.'
          : `Order saved for ${formatDay(current.date).toLowerCase()} ${current.slot.name.toLowerCase()}. You can change it until ${formatCutoff(current.cutoff)}. Tap Pay to pay now by UPI, or pay on delivery.`,
      })
      await load()
    }
  }

  if (loading) return <main className="page"><p className="muted">Loading…</p></main>

  return (
    <main className="page">
      <header className="greeting">
        <p className="eyebrow">Delivering to {profile?.block}-{profile?.flat}{communityName ? `, ${communityName}` : ''}</p>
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

          {groups.length > 1 && (
            <nav className="category-chips" aria-label="Categories">
              {['All', ...groups.map(g => g.category)].map(c => (
                <button key={c} className={c === category ? 'active' : ''} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </nav>
          )}

          {products.length === 0 && <div className="empty"><div className="status-emoji">🥛</div><p>The vendor has not added items yet.</p></div>}

          {shownGroups.map(g => (
            <section key={g.category} className="category">
              <h2 className="category-title">{g.category}</h2>
              <ul className="products">
                {g.items.map(item => {
                  const picked = item.sizes.some(p => qty[p.id])
                  const photo = item.sizes.find(p => p.image_url)?.image_url
                  return (
                    <li key={item.name} className={picked ? 'product selected' : 'product'}>
                      <div className="product-top">
                        {photo ? <img src={photo} alt="" loading="lazy" /> : <div className="img-placeholder" aria-hidden="true">{productEmoji(item.name)}</div>}
                        <div className="info">
                          <strong>{item.name}</strong>
                          <span className="muted">{item.sizes.length > 1 ? `${item.sizes.length} sizes` : item.sizes[0].unit}</span>
                        </div>
                      </div>
                      <ul className="sizes">
                        {item.sizes.map(p => (
                          <li key={p.id} className={qty[p.id] ? 'size picked' : 'size'}>
                            <span className="size-unit">{p.unit}</span>
                            <span className="price">{formatRupees(p.price_paise)}</span>
                            {qty[p.id] ? (
                              <div className="stepper">
                                <button aria-label={`Less ${p.name} ${p.unit}`} onClick={() => change(p.id, -1)}>−</button>
                                <span>{qty[p.id]}</span>
                                <button aria-label={`More ${p.name} ${p.unit}`} onClick={() => change(p.id, 1)}>+</button>
                              </div>
                            ) : (
                              <button className="add" onClick={() => change(p.id, 1)} aria-label={`Add ${p.name} ${p.unit}`}>Add</button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}

          {(itemCount > 0 || existing) && (
            <section className="card note-card">
              <label>
                Delivery note <span className="muted small">(optional)</span>
                <textarea rows={2} maxLength={300} value={note} onChange={e => setNote(e.target.value)}
                  placeholder="e.g. Leave at the door, don't ring the bell" />
              </label>
              <label className="check">
                <input type="checkbox" checked={always} onChange={e => setAlways(e.target.checked)} />
                Use this for all my deliveries
              </label>
              {profile?.delivery_note && !always && (
                <p className="hint">📝 Every delivery: {profile.delivery_note}</p>
              )}
            </section>
          )}

          <div className="checkout">
            {message && <p className={message.kind === 'ok' ? 'success' : 'error'}>{message.text}</p>}
            {locked && <p className="hint">This order is paid, so it can't be changed here. Please ask the vendor if you need a change.</p>}
            {(itemCount > 0 || existing) && <div className="checkout-row">
              <div className="total">
                <span className="muted small">{itemCount} {itemCount === 1 ? 'item' : 'items'} · pay now or on delivery</span>
                <strong>{formatRupees(total)}</strong>
              </div>
              {existing && unchanged ? (
                <button className="primary big" disabled={locked} onClick={() => navigate('/orders')}>
                  {locked ? 'Paid ✓' : `Pay ${formatRupees(existing.total_paise)} →`}
                </button>
              ) : (
                <button className="primary big" disabled={saving || locked || (itemCount === 0 && !existing)} onClick={() => save(qty)}>
                  {saving ? 'Saving…' : existing ? (itemCount === 0 ? 'Cancel order' : 'Update order') : 'Place order'}
                </button>
              )}
            </div>}
          </div>
        </>
      )}
    </main>
  )
}
