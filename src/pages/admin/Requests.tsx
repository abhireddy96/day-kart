import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Community, ItemRequest } from '../../lib/types'
import { formatDay, whatsappLink } from '../../lib/util'
import { WhatsAppIcon } from '../../components/Icons'

type Row = ItemRequest & { profiles: { name: string; phone: string; block: string; flat: string; community_id: number | null } | null }

/** Vendor sees what residents asked for, answers, and adds it to the catalogue. */
export default function Requests() {
  const navigate = useNavigate()
  const [rows, setRows] = useState<Row[]>([])
  const [communities, setCommunities] = useState<Community[]>([])
  const [show, setShow] = useState<'new' | 'done'>('new')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([
      supabase.from('item_requests').select('*, profiles(name, phone, block, flat, community_id)').order('created_at', { ascending: false }).limit(200),
      supabase.from('communities').select('*'),
    ])
    if (r.error) setError(errorMessage(r.error))
    setRows((r.data ?? []) as Row[])
    setCommunities((c.data ?? []) as Community[])
  }, [])
  useEffect(() => { void load() }, [load])

  async function answer(r: Row, status: ItemRequest['status'], suggested: string) {
    const reply = window.prompt('Message for the resident (optional)', suggested)
    if (reply === null) return
    setError('')
    const { error } = await supabase.from('item_requests')
      .update({ status, vendor_reply: reply.trim() || null, updated_at: new Date().toISOString() }).eq('id', r.id)
    if (error) setError(errorMessage(error))
    await load()
  }

  const open = rows.filter(r => r.status === 'new')
  const done = rows.filter(r => r.status !== 'new')
  const shown = show === 'new' ? open : done
  const community = (id?: number | null) => communities.find(c => c.id === id)?.name

  return (
    <main className="page">
      <h1>Requests</h1>
      <p className="muted small">Items residents asked for. Add popular ones to Products so everyone can order them.</p>
      {error && <p className="error">{error}</p>}

      <div className="tabs">
        <button className={show === 'new' ? 'tab active' : 'tab'} onClick={() => setShow('new')}>New <span className="count warn">{open.length}</span></button>
        <button className={show === 'done' ? 'tab active' : 'tab'} onClick={() => setShow('done')}>Answered</button>
      </div>

      {shown.length === 0 ? <div className="empty"><div className="status-emoji">✨</div><p>{show === 'new' ? 'No new requests.' : 'Nothing answered yet.'}</p></div> : (
        <ul className="order-list">
          {shown.map(r => (
            <li key={r.id} className="card">
              <div className="order-head">
                <strong className="grow">{r.item}</strong>
                {r.status !== 'new' && <span className={r.status === 'added' ? 'status paid' : 'status delivered'}>{r.status === 'added' ? 'Added' : "Can't get"}</span>}
              </div>
              {r.details && <p className="request-details">{r.details}</p>}
              {r.profiles && (
                <p className="muted small">
                  <span className="flat-tag">{r.profiles.block}-{r.profiles.flat}</span> {r.profiles.name}
                  {community(r.profiles.community_id) ? ` · ${community(r.profiles.community_id)}` : ''} · {formatDay(r.created_at.slice(0, 10))}
                </p>
              )}
              {r.vendor_reply && <p className="delivery-note">💬 {r.vendor_reply}</p>}
              {r.status === 'new' ? (
                <div className="action-grid">
                  <button className="primary" onClick={() => navigate(`/admin/products?new=${encodeURIComponent(r.item)}&request=${r.id}`)}>+ Add to products</button>
                  <button className="pay" onClick={() => answer(r, 'added', 'I can bring this. Order it from the app.')}>Will bring it</button>
                  <button className="pay" onClick={() => answer(r, 'declined', "Sorry, I can't get this right now.")}>Can't get it</button>
                </div>
              ) : r.profiles && (
                <a className="button whatsapp small-link" target="_blank" rel="noreferrer"
                  href={whatsappLink(r.profiles.phone, `Hi ${r.profiles.name}, about your request for ${r.item}: ${r.vendor_reply ?? (r.status === 'added' ? 'it is now available in the app.' : "sorry, I can't get it right now.")}`)}>
                  <WhatsAppIcon width={18} height={18} /> Tell on WhatsApp
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
