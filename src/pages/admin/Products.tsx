import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Product } from '../../lib/types'
import { formatRupees } from '../../lib/util'
import { productEmoji } from '../../components/Icons'

const empty = { name: '', unit: '', price: '', image_url: '', sort_order: '0' }

export default function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [form, setForm] = useState(empty)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase.from('products').select('*').order('sort_order').order('name')
    setProducts((data ?? []) as Product[])
  }, [])
  useEffect(() => { void load() }, [load])

  function startEdit(p?: Product) {
    setError('')
    if (p) {
      setEditing(p.id)
      setForm({ name: p.name, unit: p.unit, price: String(p.price_paise / 100), image_url: p.image_url ?? '', sort_order: String(p.sort_order) })
    } else {
      setEditing('new')
      setForm(empty)
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const price = Math.round(Number(form.price) * 100)
    if (!form.name.trim() || !form.unit.trim() || !Number.isFinite(price) || price < 0) {
      return setError('Name, unit and a valid price are needed.')
    }
    const row = {
      name: form.name.trim(), unit: form.unit.trim(), price_paise: price,
      image_url: form.image_url.trim() || null, sort_order: Number(form.sort_order) || 0,
    }
    const { error } = editing === 'new'
      ? await supabase.from('products').insert(row)
      : await supabase.from('products').update(row).eq('id', editing!)
    if (error) return setError(errorMessage(error))
    setEditing(null)
    await load()
  }

  async function toggle(p: Product) {
    await supabase.from('products').update({ active: !p.active }).eq('id', p.id)
    await load()
  }

  return (
    <main className="page">
      <div className="title-row">
        <h1>Products</h1>
        <button className="primary" onClick={() => startEdit()}>Add item</button>
      </div>
      <p className="muted small">Tap an item to edit it. Switch it off when it is out of stock and residents will not see it.</p>

      {editing !== null && (
        <form className="card form" onSubmit={save}>
          <h2>{editing === 'new' ? 'New item' : 'Edit item'}</h2>
          <label>Name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Toned milk" /></label>
          <div className="row">
            <label>Unit<input value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} placeholder="500 ml packet" /></label>
            <label>Price (₹)<input inputMode="decimal" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} placeholder="29" /></label>
          </div>
          <label>Photo link (optional)<input value={form.image_url} onChange={e => setForm({ ...form, image_url: e.target.value })} placeholder="https://…" /></label>
          <label>Position in list<input inputMode="numeric" value={form.sort_order} onChange={e => setForm({ ...form, sort_order: e.target.value })} /></label>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button className="primary">Save</button>
            <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}

      <ul className="admin-list">
        {products.map(p => (
          <li key={p.id} className={p.active ? 'card product-row' : 'card product-row inactive'}>
            {p.image_url ? <img className="thumb" src={p.image_url} alt="" /> : <span className="img-placeholder small" aria-hidden="true">{productEmoji(p.name)}</span>}
            <button className="grow plain" onClick={() => startEdit(p)}>
              <strong>{p.name}</strong>
              <div className="muted small">{p.unit} · {formatRupees(p.price_paise)}</div>
            </button>
            <label className="switch" title={p.active ? 'In stock' : 'Out of stock'}>
              <input type="checkbox" checked={p.active} onChange={() => toggle(p)} aria-label={`${p.name} in stock`} />
              <span />
            </label>
          </li>
        ))}
      </ul>
    </main>
  )
}
