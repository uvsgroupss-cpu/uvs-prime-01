import { useEffect, useMemo, useState } from 'react'
import {
  addAdminAttributeTerm,
  bulkDeleteAdminAttributeTerms,
  deleteAdminAttribute,
  deleteAdminAttributeTerm,
  deleteAdminTaxonomyItem,
  getAdminAttributes,
  getAdminAttributeTerms,
  getAdminTaxonomyItems,
  reorderAdminAttributeTerms,
  saveAdminAttribute,
  saveAdminAttributeTerm,
  saveAdminTaxonomyItem,
} from './api/admin-products.api'
import useConfirmation from './useConfirmation'
import AdminThumbnailUpload from './AdminThumbnailUpload'
import './AdminCategories.css'

const EMPTY_ATTRIBUTE = {
  id: '',
  name: '',
  slug: '',
  enableArchives: false,
  type: 'Select',
  orderBy: 'Custom ordering',
  shapeStyle: 'Global',
}

const EMPTY_TERM = { id: '', name: '', slug: '', description: '', image: '', color: '#2563eb', sortOrder: 0 }

function slug(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function TaxonomyAttributes({ onNavigate }) {
  const [items, setItems] = useState([])
  const [form, setForm] = useState(EMPTY_ATTRIBUTE)
  const [valueDraft, setValueDraft] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { requestConfirmation, confirmationDialog } = useConfirmation()

  useEffect(() => {
    let active = true
    getAdminAttributes().then((result) => {
      if (!active) return
      setItems(Array.isArray(result) ? result : result.items || [])
      setStatus('ready')
      setError('')
    }).catch((requestError) => {
      if (active) {
        setStatus('error')
        setError(requestError.message)
      }
    })
    return () => { active = false }
  }, [reload])

  function beginEdit(attribute) {
    setForm({ ...attribute })
    setValueDraft('')
    setSlugEdited(true)
  }

  async function save(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    let savedAttribute = null
    try {
      const payload = {
        name: form.name,
        slug: form.slug || slug(form.name),
        enableArchives: form.enableArchives,
        type: form.type,
        orderBy: form.orderBy,
        shapeStyle: form.shapeStyle,
      }
      savedAttribute = await saveAdminAttribute(form.id, payload)
      const knownValues = new Set((savedAttribute.terms || []).map((term) => term.name.toLowerCase()))
      const values = [...new Map(valueDraft.split(/[,\n|]/)
        .map((value) => value.trim())
        .filter(Boolean)
        .filter((value) => !knownValues.has(value.toLowerCase()))
        .map((value) => [value.toLowerCase(), value])).values()]
      for (const value of values) {
        await addAdminAttributeTerm(savedAttribute.id, { name: value })
      }
      setForm(EMPTY_ATTRIBUTE)
      setValueDraft('')
      setSlugEdited(false)
      setStatus('ready')
      setError('')
      setReload((value) => value + 1)
    } catch (requestError) {
      setStatus('ready')
      if (savedAttribute) {
        setForm(EMPTY_ATTRIBUTE)
        setValueDraft('')
        setSlugEdited(false)
        setReload((value) => value + 1)
        setError(`“${savedAttribute.name}” was saved, but a predefined value could not be added: ${requestError.message}`)
      } else setError(requestError.message)
    }
  }

  async function remove(attribute) {
    if (!await requestConfirmation({
      title: `Delete “${attribute.name}” and its terms?`,
      description: 'Product assignments keep their saved values.',
      confirmLabel: 'Delete attribute',
    })) return
    try {
      await deleteAdminAttribute(attribute.id)
      setItems((rows) => rows.filter((item) => item.id !== attribute.id))
      if (form.id === attribute.id) setForm(EMPTY_ATTRIBUTE)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const visible = useMemo(() => items.filter((item) => `${item.name} ${item.slug} ${item.terms.map((term) => term.name).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase())), [items, search])
  return <section className="admin-product-taxonomies">
    {error && <div className="admin-product-feedback is-error" role="alert">{error}</div>}
    <div className="admin-taxonomy-split">
      <form className="admin-product-builder-card admin-taxonomy-form" onSubmit={save}>
        <header><h2>{form.id ? 'Edit attribute' : 'Add new attribute'}</h2><p>Attributes let you define extra product data, such as size or color. You can use these attributes in the shop sidebar using the "layered nav" widgets.</p></header>
        <label className="admin-product-field"><span>Name</span><input required maxLength="80" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value, ...(!slugEdited ? { slug: slug(event.target.value) } : {}) }))} /><small>Name for the attribute (shown on the front-end).</small></label>
        <label className="admin-product-field"><span>Slug</span><input maxLength="100" value={form.slug} onChange={(event) => { setSlugEdited(true); setForm((current) => ({ ...current, slug: event.target.value })) }} /><small>Unique slug/reference for the attribute.</small></label>
        <label className="admin-product-field"><span>Predefined values</span><textarea rows="3" maxLength="2000" value={valueDraft} onChange={(event) => setValueDraft(event.target.value)} placeholder="e.g. 100% Cotton, Slim Fit, Machine wash" /><small>Enter values separated by commas or new lines. Existing values stay in the Configure terms screen.</small></label>
        <label className="admin-taxonomy-checkbox"><input type="checkbox" checked={form.enableArchives} onChange={(event) => setForm((current) => ({ ...current, enableArchives: event.target.checked }))} /><span><b>Enable Archives?</b><small>Enable this if you want this attribute to have product archives in your store.</small></span></label>
        <label className="admin-product-field"><span>Type</span><select value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}>{['Select', 'Image', 'Color', 'Button'].map((value) => <option key={value}>{value}</option>)}</select><small>Determines how this attribute's values are displayed.</small></label>
        <label className="admin-product-field"><span>Default sort order</span><select value={form.orderBy} onChange={(event) => setForm((current) => ({ ...current, orderBy: event.target.value }))}>{['Custom ordering', 'Name', 'Name (numeric)', 'Term ID'].map((value) => <option key={value}>{value}</option>)}</select><small>Determines the sort order of the terms on the frontend shop product pages. If using custom ordering, you can drag and drop the terms in this attribute.</small></label>
        <label className="admin-product-field"><span>Shape Style</span><select value={form.shapeStyle} onChange={(event) => setForm((current) => ({ ...current, shapeStyle: event.target.value }))}>{['Global', 'Circle', 'Square', 'Rounded'].map((value) => <option key={value}>{value}</option>)}</select><small>Attribute wise shape style.</small></label>
        <div className="admin-product-form-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : form.id ? 'Save changes' : 'Add attribute'}</button></div>
      </form>
      <article className="admin-product-builder-card admin-taxonomy-list">
        <header><h2>Attributes</h2><input className="admin-taxonomy-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search attributes…" aria-label="Search attributes" /></header>
        <div className="admin-taxonomy-table-wrap">
          <table className="admin-product-table admin-attributes-table">
            <thead><tr><th>Name</th><th>Slug</th><th>Type</th><th>Order by</th><th>Terms</th></tr></thead>
            <tbody>{status === 'loading' ? <tr><td colSpan="5">Loading attributes…</td></tr> : status === 'error' ? <tr><td colSpan="5" role="alert">{error}</td></tr> : visible.length ? visible.map((attribute) => <tr key={attribute.id}>
              <td><a className="admin-attribute-name" href={`/admin/attributes/${encodeURIComponent(attribute.slug)}/terms`} onClick={(event) => { event.preventDefault(); onNavigate(`/admin/attributes/${encodeURIComponent(attribute.slug)}/terms`) }}>{attribute.name}</a><span className="admin-product-actions"><button type="button" onClick={() => beginEdit(attribute)}>Edit</button><button className="is-danger" type="button" onClick={() => remove(attribute)}>Delete</button></span></td>
              <td>{attribute.slug}</td><td>{attribute.type}</td><td>{attribute.orderBy}</td>
              <td>{attribute.terms.length ? attribute.terms.map((term) => term.name).join(', ') : '—'}<a className="admin-configure-terms" href={`/admin/attributes/${encodeURIComponent(attribute.slug)}/terms`} onClick={(event) => { event.preventDefault(); onNavigate(`/admin/attributes/${encodeURIComponent(attribute.slug)}/terms`) }}>Configure terms</a></td>
            </tr>) : <tr><td colSpan="5" className="admin-taxonomy-empty">No attributes currently exist. Use the form on the left to create your first attribute.</td></tr>}</tbody>
          </table>
        </div>
      </article>
    </div>
    {confirmationDialog}
  </section>
}

function AttributeTerms({ path, onNavigate }) {
  const slugMatch = path.match(/^\/admin\/attributes\/([^/]+)\/terms$/)
  const attributeSlug = slugMatch ? decodeURIComponent(slugMatch[1]) : ''
  const [attribute, setAttribute] = useState(null)
  const [terms, setTerms] = useState([])
  const [form, setForm] = useState(EMPTY_TERM)
  const [slugEdited, setSlugEdited] = useState(false)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState([])
  const [bulkAction, setBulkAction] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { requestConfirmation, confirmationDialog } = useConfirmation()

  useEffect(() => {
    let active = true
    getAdminAttributeTerms(attributeSlug, query).then((result) => {
      if (!active) return
      setAttribute(result.attribute)
      setTerms(result.terms)
      setSelected([])
      setStatus('ready')
      setError('')
    }).catch((requestError) => {
      if (active) {
        setStatus('error')
        setError(requestError.message)
      }
    })
    return () => { active = false }
  }, [attributeSlug, query, reload])

  function edit(term) {
    setForm({ ...EMPTY_TERM, ...term, image: term.image || '', color: term.color || '#2563eb' })
    setSlugEdited(true)
  }

  async function save(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    try {
      await saveAdminAttributeTerm(attributeSlug, form.id, {
        name: form.name,
        slug: form.slug || slug(form.name),
        description: form.description,
        image: form.image || null,
        ...(attribute.type === 'Color' ? { color: form.color } : {}),
        sortOrder: Number(form.sortOrder),
      })
      setForm(EMPTY_TERM)
      setSlugEdited(false)
      setReload((value) => value + 1)
      setStatus('ready')
    } catch (requestError) {
      setStatus('ready')
      setError(requestError.message)
    }
  }

  async function remove(ids) {
    if (!ids.length || !await requestConfirmation({
      title: `Delete ${ids.length} selected term${ids.length === 1 ? '' : 's'}?`,
      description: 'This removes the term from the shared attribute list. Existing product and variation values remain unchanged.',
      confirmLabel: `Delete ${ids.length === 1 ? 'term' : 'terms'}`,
    })) return
    try {
      if (ids.length === 1) await deleteAdminAttributeTerm(attributeSlug, ids[0])
      else await bulkDeleteAdminAttributeTerms(attributeSlug, ids)
      setReload((value) => value + 1)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function reorder(term, delta) {
    const sorted = [...terms].sort((a, b) => a.sortOrder - b.sortOrder)
    const index = sorted.findIndex((item) => item.id === term.id)
    const next = index + delta
    if (next < 0 || next >= sorted.length) return
    ;[sorted[index], sorted[next]] = [sorted[next], sorted[index]]
    try {
      await reorderAdminAttributeTerms(attributeSlug, sorted.map((item) => item.id))
      setReload((value) => value + 1)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function applyBulk() {
    if (bulkAction !== 'delete') return
    await remove(selected)
    setBulkAction('')
  }

  if (status === 'error' && !attribute) return <div className="admin-product-feedback is-error" role="alert">{error}<button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onNavigate('/admin/attributes')}>Back to Attributes</button></div>
  if (!attribute) return <p role="status">Loading attribute terms…</p>
  return <section className="admin-product-taxonomies">
    <div className="admin-terms-heading"><button type="button" className="admin-terms-back" onClick={() => onNavigate('/admin/attributes')}>← Back to Attributes</button><h1>Product {attribute.name}</h1></div>
    {error && <div className="admin-product-feedback is-error" role="alert">{error}</div>}
    <div className="admin-taxonomy-split">
      <form className="admin-product-builder-card admin-taxonomy-form admin-term-form" onSubmit={save}>
        <p>Attribute terms can be assigned to products and variations.</p>
        <p className="admin-term-warning">Deleting a term removes it from this shared attribute list. Existing product and variation values are preserved; recreating a term will not change those saved values.</p>
        <h2>{form.id ? `Edit ${attribute.name}` : `Add new ${attribute.name}`}</h2>
        <label className="admin-product-field"><span>Name</span><input required maxLength="80" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value, ...(!slugEdited ? { slug: slug(event.target.value) } : {}) }))} /><small>The name is how it appears on your site.</small></label>
        <label className="admin-product-field"><span>Slug</span><input maxLength="100" value={form.slug} onChange={(event) => { setSlugEdited(true); setForm((current) => ({ ...current, slug: event.target.value })) }} /><small>The "slug" is the URL-friendly version of the name. It is usually all lowercase and contains only letters, numbers, and hyphens.</small></label>
        <label className="admin-product-field"><span>Description</span><textarea rows="4" maxLength="4000" value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /><small>The description is not prominent by default; however, some themes may show it.</small></label>
        {attribute.type === 'Image' && <AdminThumbnailUpload value={form.image} onChange={(image) => setForm((current) => ({ ...current, image }))} disabled={status === 'saving'} />}
        {attribute.type === 'Color' && <label className="admin-product-field"><span>Color Swatch</span><input type="color" value={form.color} onChange={(event) => setForm((current) => ({ ...current, color: event.target.value }))} /></label>}
        <label className="admin-product-field"><span>Sort order</span><input type="number" step="1" value={form.sortOrder} onChange={(event) => setForm((current) => ({ ...current, sortOrder: Number(event.target.value) }))} /></label>
        <div className="admin-product-form-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : form.id ? 'Save changes' : `Add new ${attribute.name}`}</button></div>
      </form>
      <article className="admin-product-builder-card admin-taxonomy-list">
        <form className="admin-terms-search" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()) }}><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${attribute.name}`} /><button className="admin-product-button admin-product-button-primary" type="submit">{`Search ${attribute.name}`}</button></form>
        <div className="admin-terms-bulk"><div><select aria-label="Bulk actions" value={bulkAction} onChange={(event) => setBulkAction(event.target.value)}><option value="">Bulk actions</option><option value="delete">Delete</option></select><button type="button" onClick={applyBulk} disabled={!selected.length || !bulkAction}>Apply</button></div><span>{terms.length} items</span></div>
        <div className="admin-taxonomy-table-wrap"><table className="admin-product-table admin-terms-table"><thead><tr><th><input type="checkbox" aria-label="Select all terms" checked={terms.length > 0 && selected.length === terms.length} onChange={(event) => setSelected(event.target.checked ? terms.map((term) => term.id) : [])} /></th><th>Name</th><th>Description</th><th>Slug</th><th>Count</th><th>Order</th></tr></thead>
          <tbody>{terms.map((term) => <tr key={term.id}><td><input type="checkbox" aria-label={`Select ${term.name}`} checked={selected.includes(term.id)} onChange={(event) => setSelected((items) => event.target.checked ? [...items, term.id] : items.filter((id) => id !== term.id))} /></td><td><strong className="admin-attribute-name">{term.name}</strong><span className="admin-product-actions"><button type="button" onClick={() => edit(term)}>Edit</button><button className="is-danger" type="button" onClick={() => remove([term.id])}>Delete</button></span></td><td>{term.description || '—'}</td><td>{term.slug}</td><td>{term.count}</td><td><button type="button" className="admin-term-reorder" aria-label={`Move ${term.name} up`} disabled={Boolean(query)} onClick={() => reorder(term, -1)}>↑</button><button type="button" className="admin-term-reorder" aria-label={`Move ${term.name} down`} disabled={Boolean(query)} onClick={() => reorder(term, 1)}>↓</button></td></tr>)}
            {!terms.length && <tr><td colSpan="6">No terms found.</td></tr>}</tbody></table></div>
        <div className="admin-terms-bulk"><div><select aria-label="Bulk actions" value={bulkAction} onChange={(event) => setBulkAction(event.target.value)}><option value="">Bulk actions</option><option value="delete">Delete</option></select><button type="button" onClick={applyBulk} disabled={!selected.length || !bulkAction}>Apply</button></div><span>{terms.length} items</span></div>
      </article>
    </div>
    {confirmationDialog}
  </section>
}

const EMPTY_TAXONOMY = { id: '', name: '', slug: '', description: '', image: '', displayType: 'default' }

function SimpleTaxonomy({ type }) {
  const singular = type === 'brands' ? 'Brand' : 'Tag'
  const [items, setItems] = useState([])
  const [form, setForm] = useState(EMPTY_TAXONOMY)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState([])
  const [bulkAction, setBulkAction] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { requestConfirmation, confirmationDialog } = useConfirmation()

  useEffect(() => {
    let active = true
    getAdminTaxonomyItems(type).then((result) => {
      if (active) { setItems(Array.isArray(result) ? result : result.items || []); setStatus('ready'); setError('') }
    }).catch((requestError) => {
      if (active) { setStatus('error'); setError(requestError.message) }
    })
    return () => { active = false }
  }, [type, reload])

  async function save(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    try {
      await saveAdminTaxonomyItem(type, form.id, {
        name: form.name,
        description: form.description || null,
        image: form.image || null,
        displayType: form.displayType,
      })
      setForm(EMPTY_TAXONOMY)
      setStatus('ready')
      setReload((value) => value + 1)
    } catch (requestError) { setStatus('ready'); setError(requestError.message) }
  }

  async function remove(ids) {
    if (!ids.length || !await requestConfirmation({
      title: ids.length === 1 ? `Delete this ${singular.toLowerCase()}?` : `Delete ${ids.length} selected ${type}?`,
      description: `This action removes the selected ${ids.length === 1 ? singular.toLowerCase() : type} from the shared catalogue.`,
      confirmLabel: `Delete ${ids.length === 1 ? singular.toLowerCase() : type}`,
    })) return
    const results = await Promise.allSettled(ids.map((id) => deleteAdminTaxonomyItem(type, id)))
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length) setError(`Could not delete ${failed.length} ${singular.toLowerCase()} item(s): ${failed[0].reason.message}`)
    setReload((value) => value + 1)
    setSelected([])
  }

  async function applyBulk() {
    if (bulkAction !== 'delete') return
    await remove(selected)
  }

  const visible = items.filter((item) => `${item.name} ${item.slug} ${item.description || ''}`.toLowerCase().includes(query.toLowerCase()))
  return <section className="admin-product-taxonomies">{error && <div className="admin-product-feedback is-error" role="alert">{error}</div>}
    <div className="admin-taxonomy-split">
      <form className="admin-product-builder-card admin-taxonomy-form" onSubmit={save}>
        <h2>{form.id ? `Edit ${singular.toLowerCase()}` : `Add new ${singular.toLowerCase()}`}</h2>
        <label className="admin-product-field"><span>Name *</span><input required maxLength="120" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value, ...(!current.id && (!current.slug || current.slug === slug(current.name)) ? { slug: slug(event.target.value) } : {}) }))} /></label>
        <label className="admin-product-field"><span>Slug *</span><input required maxLength="140" value={form.slug} onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value }))} /></label>
        <label className="admin-product-field"><span>Description</span><textarea rows="4" maxLength="4000" value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
        <label className="admin-product-field"><span>Display type</span><select value={form.displayType} onChange={(event) => setForm((current) => ({ ...current, displayType: event.target.value }))}><option value="default">Default</option><option value="products">Products</option><option value="subcategories">Subcategories</option><option value="both">Both</option></select></label>
        <AdminThumbnailUpload value={form.image} onChange={(image) => setForm((current) => ({ ...current, image }))} disabled={status === 'saving'} />
        <div className="admin-product-form-actions"><button className="admin-product-button admin-product-button-primary" type="submit" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : form.id ? 'Save changes' : `Add new ${singular.toLowerCase()}`}</button></div>
      </form>
      <article className="admin-product-builder-card admin-taxonomy-list"><header><h2>All {type}</h2></header>
        <form className="admin-terms-search" onSubmit={(event) => { event.preventDefault(); setQuery(search.trim()) }}><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${type}…`} aria-label={`Search ${type}`} /><button className="admin-product-button admin-product-button-primary">Search</button></form>
        <div className="admin-terms-bulk"><div><select aria-label="Bulk actions" value={bulkAction} onChange={(event) => setBulkAction(event.target.value)}><option value="">Bulk actions</option><option value="delete">Delete</option></select><button type="button" disabled={!selected.length || !bulkAction} onClick={applyBulk}>Apply</button></div><span>{visible.length} items</span></div>
        {status === 'loading' && <p role="status">Loading {type}…</p>}
        <div className="admin-taxonomy-table-wrap"><table className="admin-product-table admin-terms-table"><thead><tr><th><input type="checkbox" aria-label={`Select all ${type}`} checked={visible.length > 0 && selected.length === visible.length} onChange={(event) => setSelected(event.target.checked ? visible.map((item) => item.id) : [])} /></th><th>Image</th><th>Name</th><th>Description</th><th>Slug</th><th>Count</th></tr></thead>
          <tbody>{visible.map((item) => <tr key={item.id}><td><input type="checkbox" aria-label={`Select ${item.name}`} checked={selected.includes(item.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /></td><td>{item.image ? <img className="admin-taxonomy-thumbnail" src={item.image} alt="" loading="lazy" decoding="async" /> : <span className="admin-taxonomy-thumbnail-placeholder" aria-hidden="true">▧</span>}</td><td><strong className="admin-attribute-name">{item.name}</strong><span className="admin-product-actions"><button type="button" onClick={() => setForm({ id: item.id, name: item.name, slug: item.slug, description: item.description || '', image: item.image || '', displayType: item.displayType || 'default' })}>Edit</button><button type="button" className="is-danger" onClick={() => remove([item.id])}>Delete</button></span></td><td>{item.description || '—'}</td><td>{item.slug}</td><td>{item.count || 0}</td></tr>)}
          {!visible.length && status === 'ready' && <tr><td colSpan="6">No {type} found.</td></tr>}</tbody></table></div>
        <div className="admin-terms-bulk"><span>{visible.length} items</span></div>
      </article>
    </div>
    {confirmationDialog}
  </section>
}

export default function AdminProductTaxonomies({ type, path, onNavigate }) {
  if (type === 'attributes' && /^\/admin\/attributes\/[^/]+\/terms$/.test(path)) return <AttributeTerms path={path} onNavigate={onNavigate} />
  if (type === 'attributes') return <TaxonomyAttributes onNavigate={onNavigate} />
  return <SimpleTaxonomy type={type} />
}
