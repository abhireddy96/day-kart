import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Community, Order, Product, Slot } from '../../lib/types'
import { CheckIcon, PhoneIcon, productEmoji } from '../../components/Icons'
import { productLabel, addDays, cutoffFor, formatDay, formatRupees, formatTime, groupByBlock, todayIST } from '../../lib/util'

interface PickRow { product_id: number; name: string; unit: string; quantity: number }
type RunOrder = Order & { profiles: { name: string; phone: string; block: string; flat: string; community_id: number | null; delivery_note: string | null } }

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
  const [communities, setCommunities] = useState<Community[]>([])
  const [where, setWhere] = useState<number | 'all'>('all')

  useEffect(() => {
    void (async () => {
      const [s, p, c] = await Promise.all([
        supabase.from('slots').select('*').eq('active', true).order('sort_order'),
        supabase.from('products').select('*'),
        supabase.from('communities').select('*').order('sort_order').order('name'),
      ])
      setCommunities((c.data ?? []) as Community[])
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
      supabase.rpc('pick_list', { p_slot_id: slotId, p_date: date, p_community_id: where === 'all' ? null : where }),
      supabase.from('orders').select('*, order_items(*), profiles(name, phone, block, flat, community_id, delivery_note)')
        .eq('slot_id', slotId).eq('delivery_date', date).neq('status', 'cancelled'),
    ])
    if (p.error || o.error) setError(errorMessage(p.error ?? o.error))
    setPick((p.data ?? []) as PickRow[])
    setOrders((o.data ?? []) as RunOrder[])
  }, [slotId, date, where])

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
  const communityName = (id: number | null) => communities.find(c => c.id === id)?.name ?? 'No community'
  const runOrders = orders.filter(o => where === 'all' || o.profiles.community_id === where)
  // Community first (one drive per gate), then block and flat inside it.
  const byCommunity = useMemo(() => {
    const rank = (id: number | null) => { const i = communities.findIndex(c => c.id === id); return i === -1 ? 999 : i }
    const ids = [...new Set(runOrders.map(o => o.profiles.community_id))].sort((a, b) => rank(a) - rank(b))
    return ids.map(id => ({
      id,
      list: runOrders.filter(o => o.profiles.community_id === id),
      blocks: groupByBlock(runOrders.filter(o => o.profiles.community_id === id)
        .map(o => ({ ...o, block: o.profiles.block, flat: o.profiles.flat }))),
    }))
  }, [runOrders, communities])
  const orderCount = (id: number | null) => orders.filter(o => o.profiles.community_id === id).length
  const delivered = runOrders.filter(o => o.status === 'delivered').length
  const collected = runOrders.filter(o => o.paid).reduce((a, o) => a + o.total_paise, 0)
  const value = runOrders.reduce((a, o) => a + o.total_paise, 0)
  const cutoffPassed = slot && date ? cutoffFor(slot, date).getTime() <= Date.now() : false

  return (
    <main className="page">
      <h1>Delivery runs</h1>
      <div className="run-picker">
        <input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Delivery date" />
        <div className="segmented" role="group" aria-label="Slot">
          {slots.map(s => (
            <button key={s.id} className={s.id === slotId ? 'active' : ''} onClick={() => setSlotId(s.id)}>
              {s.name}<small>{formatTime(s.delivery_start)}</small>
            </button>
          ))}
        </div>
      </div>

      {slot && date && (
        <p className={cutoffPassed ? 'run-status closed' : 'run-status open'}>
          <span className="dot" /> {formatDay(date)} {slot.name.toLowerCase()} · {cutoffPassed ? 'orders closed, list is final' : 'orders still open, list may change'}
        </p>
      )}

      {communities.length > 1 && (
        <nav className="category-chips" aria-label="Community">
          <button className={where === 'all' ? 'active' : ''} onClick={() => setWhere('all')}>All <small>{orders.length}</small></button>
          {communities.map(c => (
            <button key={c.id} className={c.id === where ? 'active' : ''} onClick={() => setWhere(c.id)}>{c.name} <small>{orderCount(c.id)}</small></button>
          ))}
        </nav>
      )}

      <div className="stats">
        <div><span>Homes</span><strong>{runOrders.length}</strong></div>
        <div>
          <span>Delivered</span><strong>{delivered}<small>/{runOrders.length}</small></strong>
          <i className="meter"><b style={{ width: `${runOrders.length ? (delivered / runOrders.length) * 100 : 0}%` }} /></i>
        </div>
        <div><span>Collected</span><strong>{formatRupees(collected)}</strong><small className="muted">of {formatRupees(value)}</small></div>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="tabs">
        <button className={tab === 'pick' ? 'tab active' : 'tab'} onClick={() => setTab('pick')}>Pick list</button>
        <button className={tab === 'deliver' ? 'tab active' : 'tab'} onClick={() => setTab('deliver')}>Delivery list</button>
      </div>

      {tab === 'pick' && (
        pick.length === 0 ? <div className="empty"><div className="status-emoji">📭</div><p>No orders for this run yet.</p></div> : (
          <ul className="pick">
            {pick.map(r => (
              <li key={r.product_id}>
                <span className="img-placeholder small" aria-hidden="true">{productEmoji(r.name)}</span>
                <span className="info"><strong>{r.name}</strong><span className="muted">{r.unit}</span></span>
                <span className="big-num">{r.quantity}</span>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === 'deliver' && (
        byCommunity.length === 0 ? <div className="empty"><div className="status-emoji">📭</div><p>No orders for this run yet.</p></div> : byCommunity.map(g => (
          <section key={g.id ?? 'none'} className="community-group">
            {(communities.length > 1 || g.id === null) && (
              <h2 className="community-title">🏘️ {communityName(g.id)} <span className="count">{g.list.filter(o => o.status === 'delivered').length}/{g.list.length}</span></h2>
            )}
            {g.blocks.map(([block, list]) => (
          <section key={block} className="block-group">
            <h2>Block {block} <span className="count">{list.filter(o => o.status === 'delivered').length}/{list.length}</span></h2>
            <ul className="deliveries">
              {list.map(o => (
                <li key={o.id} className={`card delivery ${o.status}`}>
                  <div className="order-head">
                    <span className="flat-tag">{o.profiles.block}-{o.profiles.flat}</span>
                    <strong className="grow">{o.profiles.name}</strong>
                    <a href={`tel:${o.profiles.phone}`} className="icon-btn" aria-label={`Call ${o.profiles.name}`}><PhoneIcon width={18} height={18} /></a>
                  </div>
                  {(o.note || o.profiles.delivery_note) && (
                    <p className="delivery-note">📝 {[o.note, o.profiles.delivery_note].filter(Boolean).join(' · ')}</p>
                  )}
                  <div className="chips">
                    {o.order_items.map(i => (
                      <span key={i.product_id} className="chip">{i.quantity} × {productLabel(products.get(i.product_id))}</span>
                    ))}
                  </div>
                  <div className="delivery-foot">
                    <strong>{formatRupees(o.total_paise)}</strong>
                    {o.paid && <span className="status paid">Paid · {o.payment_method?.toUpperCase()}</span>}
                    {!o.paid && o.upi_payment_id && <span className="status claimed">Says paid · UPI</span>}
                  </div>
                  <div className="action-grid">
                    {o.status !== 'delivered' ? (
                      <button className="primary" onClick={() => mark(o, true, o.paid)}><CheckIcon width={18} height={18} /> Delivered</button>
                    ) : (
                      <button className="done" onClick={() => mark(o, false, o.paid)}><CheckIcon width={18} height={18} /> Delivered · undo</button>
                    )}
                    {o.paid ? (
                      <button className="secondary" onClick={() => mark(o, o.status === 'delivered', false)}>Mark unpaid</button>
                    ) : (
                      <>
                        <button className="pay" onClick={() => mark(o, true, true, 'cash')}>💵 Cash</button>
                        <button className="pay" onClick={() => mark(o, true, true, 'upi')}>📱 UPI</button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
            ))}
          </section>
        ))
      )}
    </main>
  )
}
