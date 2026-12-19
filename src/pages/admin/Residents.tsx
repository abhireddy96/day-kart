import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Community, PaymentSettings, Profile, UpiPayment } from '../../lib/types'
import { PhoneIcon, WhatsAppIcon } from '../../components/Icons'
import { compareFlats, formatRupees, isValidPin, isValidUpiId, whatsappLink } from '../../lib/util'

type WaitingPayment = UpiPayment & { profiles: { name: string; block: string; flat: string; community_id: number | null } }

interface Due { user_id: string; name: string; phone: string; block: string; flat: string; community_id: number | null; unpaid_paise: number; unpaid_orders: number; claimed_paise: number; claimed_at: string | null }

export default function Residents() {
  const [people, setPeople] = useState<Profile[]>([])
  const [dues, setDues] = useState<Due[]>([])
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [communities, setCommunities] = useState<Community[]>([])
  const [where, setWhere] = useState<number | 'all'>('all')
  const [newCommunity, setNewCommunity] = useState('')
  const [upiId, setUpiId] = useState('')
  const [payeeName, setPayeeName] = useState('')
  const [savedUpiId, setSavedUpiId] = useState('')
  const [payments, setPayments] = useState<WaitingPayment[]>([])

  const load = useCallback(async () => {
    const [p, d, c, u, w] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.rpc('dues'),
      supabase.from('communities').select('*').order('sort_order').order('name'),
      supabase.from('payment_settings').select('*').maybeSingle(),
      supabase.from('upi_payments').select('*, profiles(name, block, flat, community_id)')
        .eq('status', 'claimed').order('created_at'),
    ])
    setPayments((w.data ?? []) as WaitingPayment[])
    const pay = u.data as PaymentSettings | null
    setUpiId(pay?.upi_id ?? '')
    setPayeeName(pay?.payee_name ?? '')
    setSavedUpiId(pay?.upi_id ?? '')
    setPeople(((p.data ?? []) as Profile[]).sort(compareFlats))
    setDues((d.data ?? []) as Due[])
    setCommunities((c.data ?? []) as Community[])
  }, [])

  const communityName = (id: number | null) => communities.find(c => c.id === id)?.name ?? 'No community'
  const inPlace = (id: number | null) => where === 'all' || id === where

  async function addCommunity() {
    const name = newCommunity.trim()
    if (!name) return
    setError('')
    const { error } = await supabase.from('communities').insert({ name, sort_order: (communities.length + 1) * 10 })
    if (error) return setError(errorMessage(error))
    setNewCommunity('')
    setNote(`${name} added. New residents can pick it when they sign up.`)
    await load()
  }

  async function updateCommunity(c: Community, change: Partial<Community>) {
    setError('')
    const { error } = await supabase.from('communities').update(change).eq('id', c.id)
    if (error) setError(errorMessage(error))
    await load()
  }

  async function renameCommunity(c: Community) {
    const name = window.prompt('New name for this community', c.name)?.trim()
    if (name && name !== c.name) await updateCommunity(c, { name })
  }

  async function moveHome(p: Profile, communityId: number) {
    setError('')
    const { error } = await supabase.from('profiles').update({ community_id: communityId }).eq('id', p.id)
    if (error) setError(errorMessage(error))
    await load()
  }
  useEffect(() => { void load() }, [load])

  async function saveUpi() {
    const id = upiId.trim()
    if (id && !isValidUpiId(id)) return setError('That UPI ID does not look right. It looks like name@okaxis or 98xxxxxxxx@ybl.')
    setError('')
    const { error } = await supabase.from('payment_settings')
      .update({ upi_id: id || null, payee_name: payeeName.trim() || null, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) return setError(errorMessage(error))
    setNote(id ? 'UPI ID saved. Residents now see a "Pay with UPI" button for their balance.' : 'UPI ID removed.')
    await load()
  }

  // Acts on this one payment only, at the amount shown on its card.
  async function reviewPayment(w: WaitingPayment, received: boolean) {
    const amount = formatRupees(w.amount_paise)
    const who = `${w.profiles.name} (${w.profiles.block}-${w.profiles.flat})`
    const ask = received
      ? `Did ${amount} from ${who} arrive in your UPI app?`
      : `Mark ${amount} from ${who} as not received? Those deliveries go back to unpaid.`
    if (!window.confirm(ask)) return
    setError('')
    const { error } = await supabase.rpc('review_upi_payment', { p_payment_id: w.id, p_amount_paise: w.amount_paise, p_received: received })
    if (error) setError(errorMessage(error))
    else setNote(received ? `${amount} from ${w.profiles.name} marked paid by UPI.` : `${amount} from ${w.profiles.name} marked not received.`)
    await load()
  }

  function reminder(d: Due) {
    const amount = formatRupees(Number(d.unpaid_paise) - Number(d.claimed_paise))
    const pay = savedUpiId
      ? `You can pay by UPI to ${savedUpiId} or from My orders in the Day Kart app (${window.location.origin}/orders), or in cash.`
      : 'You can pay by cash or UPI.'
    return `Hi ${d.name}, a gentle reminder: ${amount} is due for ${d.unpaid_orders} milk/bread deliveries. ${pay} Thank you!`
  }

  async function setStatus(p: Profile, status: Profile['status']) {
    setError('')
    const { error } = await supabase.from('profiles').update({ status }).eq('id', p.id)
    if (error) setError(errorMessage(error))
    await load()
  }

  async function resetPin(p: Profile) {
    const pin = window.prompt(`New 4-digit PIN for ${p.name} (${p.block}-${p.flat})`)
    if (pin === null) return
    if (!isValidPin(pin)) return setError('PIN must be 4 digits.')
    const { error } = await supabase.rpc('reset_pin', { p_user_id: p.id, p_pin: pin })
    if (error) setError(errorMessage(error))
    else setNote(`PIN reset for ${p.name}. Tell them the new PIN.`)
  }

  const pending = people.filter(p => p.status === 'pending' && inPlace(p.community_id))
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return people.filter(p => p.status !== 'pending' && (where === 'all' || p.community_id === where) && (!f ||
      `${p.name} ${p.phone} ${p.block}-${p.flat}`.toLowerCase().includes(f)))
  }, [people, filter, where])
  const shownDues = dues.filter(d => inPlace(d.community_id))
  const totalDue = shownDues.reduce((a, d) => a + Number(d.unpaid_paise), 0)
  const waiting = payments.filter(w => inPlace(w.profiles.community_id))
  const homesIn = (id: number) => people.filter(p => p.community_id === id && p.status === 'approved').length

  return (
    <main className="page">
      <h1>Residents</h1>
      {error && <p className="error">{error}</p>}
      {note && <p className="success">{note}</p>}

      {communities.length > 1 && (
        <nav className="category-chips" aria-label="Community">
          {[{ id: 'all' as const, name: 'All communities' }, ...communities].map(c => (
            <button key={c.id} className={c.id === where ? 'active' : ''} onClick={() => setWhere(c.id)}>{c.name}</button>
          ))}
        </nav>
      )}

      {pending.length > 0 && (
        <>
          <h2>Waiting for approval <span className="count warn">{pending.length}</span></h2>
          <ul className="admin-list">
            {pending.map(p => (
              <li key={p.id} className="card highlight">
                <div>
                  <strong><span className="flat-tag">{p.block}-{p.flat}</span> {p.name}</strong>
                  <div className="muted small">{p.phone} · {communityName(p.community_id)}</div>
                </div>
                <div className="actions">
                  <button className="primary" onClick={() => setStatus(p, 'approved')}>Approve</button>
                  <button className="secondary" onClick={() => setStatus(p, 'blocked')}>Reject</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {waiting.length > 0 && (
        <>
          <h2>Check UPI payments <span className="count warn">{waiting.length}</span></h2>
          <p className="muted small">These residents say they paid by UPI. Find each amount in your UPI app, then confirm.</p>
          <ul className="admin-list">
            {waiting.map(w => (
              <li key={w.id} className="card highlight">
                <div>
                  <strong><span className="flat-tag">{w.profiles.block}-{w.profiles.flat}</span> {w.profiles.name}</strong>
                  <div className="muted small">Says paid <b>{formatRupees(w.amount_paise)}</b> for {w.order_ids.length} {w.order_ids.length === 1 ? 'delivery' : 'deliveries'} · {new Date(w.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
                </div>
                <div className="actions">
                  <button className="primary" onClick={() => reviewPayment(w, true)}>Received {formatRupees(w.amount_paise)}</button>
                  <button className="secondary" onClick={() => reviewPayment(w, false)}>Not received</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Unpaid <span className="count due">{formatRupees(totalDue)}</span></h2>
      {shownDues.length === 0 ? <p className="muted">Everyone has paid.</p> : (
        <ul className="admin-list">
          {shownDues.map(d => (
            <li key={d.user_id} className="card">
              <div>
                <strong><span className="flat-tag">{d.block}-{d.flat}</span> {d.name}</strong>
                <div className="muted small">{where === 'all' && communities.length > 1 ? `${communityName(d.community_id)} · ` : ''}{d.unpaid_orders} deliveries · <b className="due-amt">{formatRupees(Number(d.unpaid_paise))}</b></div>
                {Number(d.claimed_paise) > 0 && <div className="claim-line">⏳ Says paid {formatRupees(Number(d.claimed_paise))} by UPI</div>}
              </div>
              {Number(d.unpaid_paise) > Number(d.claimed_paise) && (
                <a className="button whatsapp" target="_blank" rel="noreferrer" href={whatsappLink(d.phone, reminder(d))}>
                  <WhatsAppIcon width={18} height={18} /> Remind
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className={savedUpiId ? 'card form upi-settings' : 'card form upi-settings highlight'}>
        <h2>📱 UPI payments</h2>
        <p className="muted small">
          {savedUpiId
            ? 'Residents pay their balance straight to this UPI ID from their UPI app. No fees.'
            : 'Add your UPI ID so residents can pay their balance from GPay, PhonePe or Paytm. No fees.'}
        </p>
        <label>Your UPI ID<input value={upiId} placeholder="e.g. 98xxxxxxxx@ybl" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={e => setUpiId(e.target.value)} /></label>
        <label>Name shown when paying<input value={payeeName} placeholder="e.g. Ravi Dairy" onChange={e => setPayeeName(e.target.value)} /></label>
        <button className="primary" onClick={saveUpi}>Save</button>
        <p className="muted small">Tip: a business UPI ID (GPay for Business, PhonePe Business, Paytm for Business) works best. Some apps limit payment links to personal IDs.</p>
      </div>

      <h2>All homes <span className="count">{shown.length}</span></h2>
      <input className="search" placeholder="Search name, phone or flat" value={filter} onChange={e => setFilter(e.target.value)} />
      <ul className="admin-list">
        {shown.map(p => (
          <li key={p.id} className={p.status === 'blocked' ? 'card inactive' : 'card'}>
            <div>
              <strong><span className="flat-tag">{p.block}-{p.flat}</span> {p.name}{p.is_admin ? ' · vendor' : ''}</strong>
              <div className="muted small"><a href={`tel:${p.phone}`}><PhoneIcon width={13} height={13} /> {p.phone}</a>{where === 'all' && communities.length > 1 ? ` · ${communityName(p.community_id)}` : ''}{p.status === 'blocked' ? ' · paused' : ''}</div>
              {p.delivery_note && <div className="note-line">📝 {p.delivery_note}</div>}
              {communities.length > 1 && !p.is_admin && (
                <select className="mini-select" value={p.community_id ?? ''} aria-label={`Community of ${p.name}`}
                  onChange={e => moveHome(p, Number(e.target.value))}>
                  {p.community_id === null && <option value="">No community</option>}
                  {communities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>
            {!p.is_admin && (
              <div className="actions">
                <button className="secondary" onClick={() => resetPin(p)}>Reset PIN</button>
                {p.status === 'approved'
                  ? <button className="secondary" onClick={() => setStatus(p, 'blocked')}>Pause</button>
                  : <button onClick={() => setStatus(p, 'approved')}>Activate</button>}
              </div>
            )}
          </li>
        ))}
      </ul>

      <h2>Communities <span className="count">{communities.length}</span></h2>
      <p className="muted small">Each gated community you deliver to. New residents pick one when they sign up.</p>
      <ul className="admin-list">
        {communities.map(c => (
          <li key={c.id} className={c.active ? 'card' : 'card inactive'}>
            <button className="plain grow" onClick={() => renameCommunity(c)}>
              <strong>🏘️ {c.name}</strong>
              <div className="muted small">{homesIn(c.id)} {homesIn(c.id) === 1 ? 'home' : 'homes'} · <span className="edit-link">Rename</span></div>
            </button>
            <label className="switch" title={c.active ? 'Taking sign-ups' : 'Hidden from sign-up'}>
              <input type="checkbox" checked={c.active} onChange={() => updateCommunity(c, { active: !c.active })} aria-label={`${c.name} open for sign-up`} />
              <span />
            </label>
          </li>
        ))}
      </ul>
      <form className="add-row" onSubmit={e => { e.preventDefault(); void addCommunity() }}>
        <input value={newCommunity} onChange={e => setNewCommunity(e.target.value)} placeholder="New community, e.g. Prestige Lakeside" />
        <button className="primary" disabled={!newCommunity.trim()}>Add</button>
      </form>
    </main>
  )
}
