import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Order, Product, Slot } from '../../lib/types'
import { addDays, cutoffFor, formatDay, formatRupees, formatTime, groupByBlock, todayIST } from '../../lib/util'

interface PickRow { product_id: number; name: string; unit: string; quantity: number }
type RunOrder = Order & { profiles: { name: string; phone: string; block: string; flat: string } }

/** The run to show first: the next slot whose delivery has not ended. */
function defaultRun(slots: Slot[], now: Date): { date: string; slotId: number } | null {
  const today = todayIST(now)
  for (const date of [today, addDays(today, 1)]) {
    for (const s of slots) {
      const end = cutoffFor({ cutoff_time: s.delivery_end, cutoff_days_before: 0 }, date)
      if (end.getTime() > now.getTime()) return { date, slotId: s.id }
    }
  }
  return slots[0] ? { date: addDays(today, 1), slotId: slots[0].id } : null
}

export default function Runs() {
  const [slots, setSlots] = useState<Slot[]>([])
  const [products, setProducts] = useState<Map<number, Product>>(new Map())
  const [date, setDate] = useState('')
  const [slotId, setSlotId] = useState<number | null>(null)
  const [tab, setTab] = useState<'pick' | 'deliver'>('pick')
  const [pick, setPick] = useState<PickRow[]>([])
  const [orders, setOrders] = useState<RunOrder[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    void (async () => {
      const [s, p] = await Promise.all([
        supabase.from('slots').select('*').eq('active', true).order('sort_order'),
        supabase.from('products').select('*'),
      ])
      const list = (s.data ?? []) as Slot[]
      setSlots(list)
      setProducts(new Map(((p.data ?? []) as Product[]).map(x => [x.id, x])))
      const d = defaultRun(list, new Date())
      if (d) { setDate(d.date); setSlotId(d.slotId) }
    })()
  }, [])

  const load = useCallback(async () => {
    if (!slotId || !date) return
    const [p, o] = await Promise.all([
      supabase.rpc('pick_list', { p_slot_id: slotId, p_date: date }),
      supabase.from('orders').select('*, order_items(*), profiles(name, phone, block, flat)')
        .eq('slot_id', slotId).eq('delivery_date', date).neq('status', 'cancelled'),
    ])
    if (p.error || o.error) setError(errorMessage(p.error ?? o.error))
    setPick((p.data ?? []) as PickRow[])
    setOrders((o.data ?? []) as RunOrder[])
  }, [slotId, date])

  useEffect(() => { void load() }, [load])

  async function mark(order: RunOrder, delivered: boolean, paid: boolean, method?: 'cash' | 'upi') {
    setError('')
    const { error } = await supabase.rpc('mark_order', {
      p_order_id: order.id, p_delivered: delivered, p_paid: paid, p_method: method ?? null,
    })
    if (error) setError(errorMessage(error))
    await load()
  }

  const slot = slots.find(s => s.id === slotId)
  const groups = useMemo(
    () => groupByBlock(orders.map(o => ({ ...o, block: o.profiles.block, flat: o.profiles.flat }))),
    [orders],
  )
  const delivered = orders.filter(o => o.status === 'delivered').length
  const collected = orders.filter(o => o.paid).reduce((a, o) => a + o.total_paise, 0)
  const value = orders.reduce((a, o) => a + o.total_paise, 0)
  const cutoffPassed = slot && date ? cutoffFor(slot, date).getTime() <= Date.now() : false

  return (
    <main className="page">
      <h1>Delivery runs</h1>
      <div className="run-picker">
        <input type="date" value={date} onChange={e => setDate(e.target.value)} />
        <select value={slotId ?? ''} onChange={e => setSlotId(Number(e.target.value))}>
          {slots.map(s => <option key={s.id} value={s.id}>{s.name} ({formatTime(s.delivery_start)})</option>)}
        </select>
      </div>

      {slot && date && (
        <p className="muted">
          {formatDay(date)} {slot.name.toLowerCase()} · {cutoffPassed ? 'orders closed' : 'orders still open, list may change'}
        </p>
      )}

      <div className="stats">
        <div><strong>{orders.length}</strong><span>homes</span></div>
        <div><strong>{delivered}/{orders.length}</strong><span>delivered</span></div>
        <div><strong>{formatRupees(collected)}</strong><span>of {formatRupees(value)} collected</span></div>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="tabs">
        <button className={tab === 'pick' ? 'tab active' : 'tab'} onClick={() => setTab('pick')}>Pick list</button>
        <button className={tab === 'deliver' ? 'tab active' : 'tab'} onClick={() => setTab('deliver')}>Delivery list</button>
      </div>

      {tab === 'pick' && (
        pick.length === 0 ? <p className="muted">No orders for this run.</p> : (
          <table className="pick">
            <thead><tr><th>Item</th><th className="num">Qty</th></tr></thead>
            <tbody>
              {pick.map(r => (
                <tr key={r.product_id}><td>{r.name} <span className="muted">{r.unit}</span></td><td className="num big-num">{r.quantity}</td></tr>
              ))}
            </tbody>
          </table>
        )
      )}

      {tab === 'deliver' && (
        groups.length === 0 ? <p className="muted">No orders for this run.</p> : groups.map(([block, list]) => (
          <section key={block} className="block-group">
            <h2>Block {block} <span className="muted">({list.length})</span></h2>
            <ul className="deliveries">
              {list.map(o => (
                <li key={o.id} className={`card delivery ${o.status}`}>
                  <div className="order-head">
                    <strong>{o.profiles.block}-{o.profiles.flat} · {o.profiles.name}</strong>
                    <a href={`tel:${o.profiles.phone}`} className="small">Call</a>
                  </div>
                  <ul className="items">
                    {o.order_items.map(i => (
                      <li key={i.product_id}>{i.quantity} × {products.get(i.product_id)?.name}</li>
                    ))}
                  </ul>
                  <div className="order-total">{formatRupees(o.total_paise)}</div>
                  <div className="actions">
                    {o.status !== 'delivered' ? (
                      <button className="primary" onClick={() => mark(o, true, false)}>Delivered</button>
                    ) : (
                      <button className="secondary" onClick={() => mark(o, false, false)}>Undo delivered</button>
                    )}
                    {o.paid ? (
                      <button className="secondary" onClick={() => mark(o, o.status === 'delivered', false)}>
                        Paid {o.payment_method?.toUpperCase()} · undo
                      </button>
                    ) : (
                      <>
                        <button onClick={() => mark(o, true, true, 'cash')}>Paid cash</button>
                        <button onClick={() => mark(o, true, true, 'upi')}>Paid UPI</button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  )
}
