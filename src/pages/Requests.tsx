import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errorMessage, supabase } from '../lib/supabase'
import type { ItemRequest } from '../lib/types'
import { formatDay } from '../lib/util'

const STATUS: Record<ItemRequest['status'], { label: string; className: string }> = {
  new: { label: 'Sent to vendor', className: 'status' },
  added: { label: 'Available now', className: 'status paid' },
  declined: { label: 'Not available', className: 'status delivered' },
}

/** Residents ask the vendor to stock something that is not in the catalogue. */
export default function Requests() {
  const [list, setList] = useState<ItemRequest[]>([])
  const [item, setItem] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('item_requests').select('*').order('created_at', { ascending: false })
    setList((data ?? []) as ItemRequest[])
  }, [])
  useEffect(() => { void load() }, [load])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (item.trim().length < 2) return setMessage({ kind: 'error', text: 'Please write the item you need.' })
    setBusy(true)
    setMessage(null)
    const { error } = await supabase.from('item_requests').insert({ item: item.trim(), details: details.trim() || null })
    setBusy(false)
    if (error) return setMessage({ kind: 'error', text: errorMessage(error) })
    setItem('')
    setDetails('')
    setMessage({ kind: 'ok', text: 'Sent. The vendor will let you know here.' })
    await load()
  }

  async function withdraw(r: ItemRequest) {
    await supabase.from('item_requests').delete().eq('id', r.id)
    await load()
  }

  return (
    <main className="page">
      <p className="eyebrow">Can't find something?</p>
      <h1>Request an item</h1>
      <p className="muted">Ask for anything the vendor can bring: another Nandini product, a bigger pack, sweets for a festival, or a one-off special order.</p>

      <form className="card form" onSubmit={submit}>
        <label>What do you need?
          <input value={item} maxLength={100} onChange={e => setItem(e.target.value)} placeholder="e.g. Nandini Goodlife milk 1 L" />
        </label>
        <label>Details <span className="muted small">(optional)</span>
          <textarea rows={2} maxLength={300} value={details} onChange={e => setDetails(e.target.value)} placeholder="How many, how often, which day" />
        </label>
        {message && <p className={message.kind === 'ok' ? 'success' : 'error'}>{message.text}</p>}
        <button className="primary big" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
      </form>

      <h2>My requests</h2>
      {list.length === 0 ? <p className="muted">No requests yet.</p> : (
        <ul className="order-list">
          {list.map(r => (
            <li key={r.id} className="card">
              <div className="order-head">
                <strong>{r.item}</strong>
                <span className={STATUS[r.status].className}>{STATUS[r.status].label}</span>
              </div>
              {r.details && <p className="muted small request-details">{r.details}</p>}
              {r.vendor_reply && <p className="delivery-note">💬 {r.vendor_reply}</p>}
              <div className="request-foot">
                <span className="muted small">{formatDay(r.created_at.slice(0, 10))}</span>
                {r.status === 'new' && <button className="link small" onClick={() => withdraw(r)}>Withdraw</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
