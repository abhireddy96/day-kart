import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { errorMessage, supabase } from '../../lib/supabase'
import type { Product } from '../../lib/types'
import { CATEGORY_ORDER, formatRupees, groupProducts } from '../../lib/util'
import { productEmoji } from '../../components/Icons'

const empty = { category: 'Milk', name: '', unit: '', price: '', image_url: '', sort_order: '0' }

export default function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [form, setForm] = useState(empty)
  const [error, setError] = useState('')
  const [params, setParams] = useSearchParams()
  const fromRequest = params.get('request')

  // Opened from a resident's request: start a new item with its name.
  useEffect(() => {
    const name = params.get('new')
    if (name) {
      setEditing('new')
      setForm(f => ({ ...f, category: 'Other', name }))
    }
  }, [params])

  const load = useCallback(async () => {
    const { data } = await supabase.from('products').select('*').order('sort_order').order('name')
    setProducts((data ?? []) as Product[])
  }, [])
  useEffect(() => { void load() }, [load])

  const nextSort = () => Math.max(0, ...products.map(p => p.sort_order)) + 10

  function startEdit(p?: Product) {
    setError('')
    if (p) {
      setEditing(p.id)
      setForm({ category: p.category, name: p.name, unit: p.unit, price: String(p.price_paise / 100), image_url: p.image_url ?? '', sort_order: String(p.sort_order) })
    } else {
      setEditing('new')
      setForm({ ...empty, sort_order: String(nextSort()) })
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** New pack size of an existing item: same name, category and photo. */
  function addSize(p: Product) {
    setError('')
    setEditing('new')
    setForm({ ...empty, category: p.category, name: p.name, image_url: p.image_url ?? '', sort_order: String(p.sort_order + 1) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function remove(id: number) {
    // Items that were ever ordered stay (old orders point to them): switch them off instead.
    const { error } = await supabase.from('products').delete().eq('id', id)
    if (error) return setError('This size has past orders, so it cannot be deleted. Switch it off instead.')
    setEditing(null)
    await load()
  }

  const groups = groupProducts(products)
  const categories = [...new Set([...CATEGORY_ORDER, ...products.map(p => p.category)])]

  async function save(e: FormEvent) {
    e.preventDefault()
    const price = Math.round(Number(form.price) * 100)
    if (!form.name.trim() || !form.unit.trim() || !Number.isFinite(price) || price < 0) {
      return setError('Name, size and a valid price are needed.')
    }
    const row = {
      category: form.category.trim() || 'Other',
      name: form.name.trim(), unit: form.unit.trim(), price_paise: price,
      image_url: form.image_url.trim() || null, sort_order: Number(form.sort_order) || 0,
    }
    const { error } = editing === 'new'
      ? await supabase.from('products').insert(row)
      : await supabase.from('products').update(row).eq('id', editing!)
    if (error) return setError(errorMessage(error))
    if (editing === 'new' && fromRequest) {
      await supabase.from('item_requests').update({
        status: 'added', vendor_reply: `Added: ${row.name} ${row.unit}. You can order it now.`, updated_at: new Date().toISOString(),
      }).eq('id', Number(fromRequest))
      setParams({})
    }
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
      <p className="muted small">Tap a size to change its price. Switch a size off when it is out of stock and residents will not see it.</p>

      {editing !== null && (
        <form className="card form" onSubmit={save}>
          <h2>{editing === 'new' ? 'New item or size' : 'Edit size'}</h2>
          {fromRequest && editing === 'new' && <p className="hint">From a resident's request. Saving tells them it's available.</p>}
          <div className="row">
            <label>Category
              <input list="categories" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="Milk" />
              <datalist id="categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
            </label>
            <label>Name<input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Toned milk" /></label>
          </div>
          <p className="hint">Sizes with the same name show as one item, for example Toned milk 500 ml and 1 L.</p>
          <div className="row">
            <label>Size<input value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} placeholder="500 ml" /></label>
            <label>Price (₹)<input inputMode="decimal" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} placeholder="29" /></label>
          </div>
          <label>Photo link (optional)<input value={form.image_url} onChange={e => setForm({ ...form, image_url: e.target.value })} placeholder="https://…" /></label>
          <label>Position in list<input inputMode="numeric" value={form.sort_order} onChange={e => setForm({ ...form, sort_order: e.target.value })} /></label>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button className="primary">Save</button>
            <button type="button" className="secondary" onClick={() => { setEditing(null); if (fromRequest) setParams({}) }}>Cancel</button>
            {editing !== 'new' && <button type="button" className="danger" onClick={() => remove(editing)}>Delete</button>}
          </div>
        </form>
      )}

      {groups.map(g => (
        <section key={g.category}>
          <h2 className="category-title">{g.category} <span className="count">{g.items.length}</span></h2>
          <ul className="admin-list">
            {g.items.map(item => (
              <li key={item.name} className="card product-admin">
                <div className="product-top">
                  {item.sizes[0].image_url ? <img className="thumb" src={item.sizes[0].image_url} alt="" /> : <span className="img-placeholder small" aria-hidden="true">{productEmoji(item.name)}</span>}
                  <strong className="grow">{item.name}</strong>
                  <button className="secondary small-btn" onClick={() => addSize(item.sizes[0])}>+ Size</button>
                </div>
                <ul className="sizes">
                  {item.sizes.map(p => (
                    <li key={p.id} className={p.active ? 'size' : 'size inactive'}>
                      <button className="plain grow size-edit" onClick={() => startEdit(p)}>
                        <span className="size-unit">{p.unit}</span>
                        <span className="price">{formatRupees(p.price_paise)}</span>
                        <span className="edit-link">Edit</span>
                      </button>
                      <label className="switch" title={p.active ? 'In stock' : 'Out of stock'}>
                        <input type="checkbox" checked={p.active} onChange={() => toggle(p)} aria-label={`${p.name} ${p.unit} in stock`} />
                        <span />
                      </label>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
