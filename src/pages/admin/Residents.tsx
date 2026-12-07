import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Profile } from '../../lib/types'
import { PhoneIcon, WhatsAppIcon } from '../../components/Icons'
import { compareFlats, formatRupees, isValidPin, whatsappLink } from '../../lib/util'

interface Due { user_id: string; name: string; phone: string; block: string; flat: string; unpaid_paise: number; unpaid_orders: number }

export default function Residents() {
  const [people, setPeople] = useState<Profile[]>([])
  const [dues, setDues] = useState<Due[]>([])
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    const [p, d] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.rpc('dues'),
    ])
    setPeople(((p.data ?? []) as Profile[]).sort(compareFlats))
    setDues((d.data ?? []) as Due[])
  }, [])
  useEffect(() => { void load() }, [load])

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

  const pending = people.filter(p => p.status === 'pending')
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return people.filter(p => p.status !== 'pending' && (!f ||
      `${p.name} ${p.phone} ${p.block}-${p.flat}`.toLowerCase().includes(f)))
  }, [people, filter])
  const totalDue = dues.reduce((a, d) => a + Number(d.unpaid_paise), 0)

  return (
    <main className="page">
      <h1>Residents</h1>
      {error && <p className="error">{error}</p>}
      {note && <p className="success">{note}</p>}

      {pending.length > 0 && (
        <>
          <h2>Waiting for approval <span className="count warn">{pending.length}</span></h2>
          <ul className="admin-list">
            {pending.map(p => (
              <li key={p.id} className="card highlight">
                <div>
                  <strong><span className="flat-tag">{p.block}-{p.flat}</span> {p.name}</strong>
                  <div className="muted small">{p.phone} · new sign-up</div>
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

      <h2>Unpaid <span className="count due">{formatRupees(totalDue)}</span></h2>
      {dues.length === 0 ? <p className="muted">Everyone has paid.</p> : (
        <ul className="admin-list">
          {dues.map(d => (
            <li key={d.user_id} className="card">
              <div>
                <strong><span className="flat-tag">{d.block}-{d.flat}</span> {d.name}</strong>
                <div className="muted small">{d.unpaid_orders} deliveries · <b className="due-amt">{formatRupees(Number(d.unpaid_paise))}</b></div>
              </div>
              <a className="button whatsapp" target="_blank" rel="noreferrer"
                href={whatsappLink(d.phone, `Hi ${d.name}, a gentle reminder: ${formatRupees(Number(d.unpaid_paise))} is due for ${d.unpaid_orders} milk/bread deliveries. You can pay by cash or UPI. Thank you!`)}>
                <WhatsAppIcon width={18} height={18} /> Remind
              </a>
            </li>
          ))}
        </ul>
      )}

      <h2>All homes <span className="count">{shown.length}</span></h2>
      <input className="search" placeholder="Search name, phone or flat" value={filter} onChange={e => setFilter(e.target.value)} />
      <ul className="admin-list">
        {shown.map(p => (
          <li key={p.id} className={p.status === 'blocked' ? 'card inactive' : 'card'}>
            <div>
              <strong><span className="flat-tag">{p.block}-{p.flat}</span> {p.name}{p.is_admin ? ' · vendor' : ''}</strong>
              <div className="muted small"><a href={`tel:${p.phone}`}><PhoneIcon width={13} height={13} /> {p.phone}</a>{p.status === 'blocked' ? ' · paused' : ''}</div>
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
    </main>
  )
}
