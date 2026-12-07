import { useCallback, useEffect, useState } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Slot, SlotClosure } from '../../lib/types'
import { addDays, formatDay, formatTime, todayIST } from '../../lib/util'

export default function Slots() {
  const [slots, setSlots] = useState<Slot[]>([])
  const [closures, setClosures] = useState<SlotClosure[]>([])
  const [closeDate, setCloseDate] = useState(addDays(todayIST(), 1))
  const [closeSlot, setCloseSlot] = useState<number | 'all'>('all')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  const load = useCallback(async () => {
    const [s, c] = await Promise.all([
      supabase.from('slots').select('*').order('sort_order'),
      supabase.from('slot_closures').select('*').gte('delivery_date', todayIST()).order('delivery_date'),
    ])
    setSlots((s.data ?? []) as Slot[])
    setClosures((c.data ?? []) as SlotClosure[])
  }, [])
  useEffect(() => { void load() }, [load])

  function update(id: number, patch: Partial<Slot>) {
    setSlots(list => list.map(s => (s.id === id ? { ...s, ...patch } : s)))
    setSaved('')
  }

  async function saveSlot(s: Slot) {
    setError('')
    const { error } = await supabase.from('slots').update({
      name: s.name, delivery_start: s.delivery_start, delivery_end: s.delivery_end,
      cutoff_time: s.cutoff_time, cutoff_days_before: s.cutoff_days_before, active: s.active,
    }).eq('id', s.id)
    if (error) setError(errorMessage(error))
    else setSaved(`${s.name} saved.`)
  }

  async function addClosure() {
    setError('')
    const rows = (closeSlot === 'all' ? slots.map(s => s.id) : [closeSlot])
      .map(id => ({ slot_id: id, delivery_date: closeDate }))
    const { error } = await supabase.from('slot_closures').upsert(rows)
    if (error) setError(errorMessage(error))
    await load()
  }

  async function removeClosure(c: SlotClosure) {
    await supabase.from('slot_closures').delete().eq('slot_id', c.slot_id).eq('delivery_date', c.delivery_date)
    await load()
  }

  const name = (id: number) => slots.find(s => s.id === id)?.name ?? ''

  return (
    <main className="page">
      <h1>Slots and holidays</h1>
      {error && <p className="error">{error}</p>}
      {saved && <p className="success">{saved}</p>}

      {slots.map(s => (
        <div key={s.id} className="card form">
          <div className="title-row">
            <input className="inline-title" value={s.name} onChange={e => update(s.id, { name: e.target.value })} />
            <label className="switch" title={s.active ? 'Running' : 'Paused'}>
              <input type="checkbox" checked={s.active} onChange={e => update(s.id, { active: e.target.checked })} aria-label={`${s.name} running`} />
              <span />
            </label>
          </div>
          <div className="row">
            <label>Delivery from<input type="time" value={s.delivery_start.slice(0, 5)} onChange={e => update(s.id, { delivery_start: e.target.value })} /></label>
            <label>to<input type="time" value={s.delivery_end.slice(0, 5)} onChange={e => update(s.id, { delivery_end: e.target.value })} /></label>
          </div>
          <div className="row">
            <label>Orders close at<input type="time" value={s.cutoff_time.slice(0, 5)} onChange={e => update(s.id, { cutoff_time: e.target.value })} /></label>
            <label>
              on
              <select value={s.cutoff_days_before} onChange={e => update(s.id, { cutoff_days_before: Number(e.target.value) })}>
                <option value={0}>the same day</option>
                <option value={1}>the day before</option>
              </select>
            </label>
          </div>
          <p className="hint">
            Residents see: delivery {formatTime(s.delivery_start)}–{formatTime(s.delivery_end)}, order by {formatTime(s.cutoff_time)} {s.cutoff_days_before ? 'the day before' : 'the same day'}.
          </p>
          <button className="primary" onClick={() => saveSlot(s)}>Save {s.name}</button>
        </div>
      ))}

      <h2>No-delivery days</h2>
      <div className="card form">
        <div className="row">
          <label>Date<input type="date" value={closeDate} min={todayIST()} onChange={e => setCloseDate(e.target.value)} /></label>
          <label>
            Slot
            <select value={closeSlot} onChange={e => setCloseSlot(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
              <option value="all">All slots</option>
              {slots.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <button className="primary" onClick={addClosure}>Close for that day</button>
        <p className="muted small">Residents who already ordered for a closed slot should be told directly.</p>
      </div>
      <ul className="admin-list">
        {closures.map(c => (
          <li key={`${c.slot_id}:${c.delivery_date}`} className="card">
            <span>{formatDay(c.delivery_date)} ({c.delivery_date}) · {name(c.slot_id)}</span>
            <button className="secondary" onClick={() => removeClosure(c)}>Reopen</button>
          </li>
        ))}
      </ul>
    </main>
  )
}
