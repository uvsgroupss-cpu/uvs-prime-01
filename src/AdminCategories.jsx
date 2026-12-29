import { useEffect, useMemo, useState } from 'react'
import {
  deleteAdminCategory,
  getAdminCategory,
  getAdminCategoryOptions,
  listAdminCategories,
  saveAdminCategory,
} from './api/admin-products.api'
import useConfirmation from './useConfirmation'
import AdminThumbnailUpload from './AdminThumbnailUpload'
import './AdminCategories.css'

const EMPTY_CATEGORY = {
  name: '',
  slug: '',
  image: '',
  description: '',
  displayType: 'default',
  parentId: '',
  sortOrder: '0',
  isActive: true,
}

function hierarchyName(category, categoriesById) {
  const names = [category.name]
  let parentId = category.parentId
  const seen = new Set([category.id])
  while (parentId && categoriesById.has(parentId) && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = categoriesById.get(parentId)
    names.unshift(parent.name)
    parentId = parent.parentId
  }
  return names.join(' / ')
}

function hierarchyParentName(category, categoriesById) {
  if (!category.parentId || !categoriesById.has(category.parentId)) return ''
  return hierarchyName(categoriesById.get(category.parentId), categoriesById)
}

function categoryDepth(category, categoriesById) {
  let depth = 0
  let parentId = category.parentId
  const seen = new Set([category.id])
  while (parentId && categoriesById.has(parentId) && !seen.has(parentId)) {
    seen.add(parentId)
    parentId = categoriesById.get(parentId).parentId
    depth += 1
  }
  return depth
}

function CategoryList({ onNavigate }) {
  const [items, setItems] = useState([])
  const [options, setOptions] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ q: '', status: '', parentId: '' })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState([])
  const [bulkAction, setBulkAction] = useState('')
  const { requestConfirmation, confirmationDialog } = useConfirmation()

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    Promise.all([
      listAdminCategories(query),
      getAdminCategoryOptions(),
    ]).then(([result, allCategories]) => {
      if (!active) return
      setItems(result.items)
      setPagination(result.pagination)
      setOptions(allCategories)
      setStatus('ready')
      setError('')
    }).catch((requestError) => {
      if (!active) return
      setStatus('error')
      setError(requestError.message)
    })
    return () => { active = false }
  }, [filters, pagination.page, pagination.limit, reload])

  const categoriesById = useMemo(() => new Map(options.map((category) => [category.id, category])), [options])

  function changeFilter(name, value) {
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: value }))
  }

  function search(event) {
    event.preventDefault()
    const q = searchInput.trim()
    if (q === filters.q && pagination.page === 1) return
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, q }))
  }

  async function deactivate(category) {
    if (category.childrenCount > 0) {
      setError('Move or deactivate this category’s child categories before deactivating it.')
      setStatus('error')
      return
    }
    if (!await requestConfirmation({
      title: `Deactivate “${category.name}”?`,
      description: 'Products and historical category references will be preserved.',
      confirmLabel: 'Deactivate category',
    })) return
    setStatus('loading')
    try {
      await deleteAdminCategory(category.id)
      setReload((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
      setStatus('error')
    }
  }

  async function applyBulkAction() {
    if (bulkAction !== 'deactivate' || !selected.length) return
    if (!await requestConfirmation({
      title: `Deactivate ${selected.length} selected categories?`,
      description: 'Product references will be preserved.',
      confirmLabel: 'Deactivate categories',
    })) return
    const results = await Promise.allSettled(selected.map((id) => deleteAdminCategory(id)))
    const failed = results.filter((result) => result.status === 'rejected')
    setSelected([])
    setBulkAction('')
    if (failed.length) setError(`${failed.length} category update(s) failed: ${failed[0].reason.message}`)
    setReload((value) => value + 1)
  }

  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} categories`
    : '0 categories'

  return (
    <section className="admin-categories">
      <div className="admin-categories-toolbar">
        <form className="admin-categories-filters" onSubmit={search}>
          <label className="admin-category-search">
            <span className="admin-category-sr-only">Search categories</span>
            <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search category name or slug" />
          </label>
          <label>
            <span className="admin-category-sr-only">Filter by status</span>
            <select value={filters.status} onChange={(event) => changeFilter('status', event.target.value)}>
              <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </label>
          <label>
            <span className="admin-category-sr-only">Filter by parent</span>
            <select value={filters.parentId} onChange={(event) => changeFilter('parentId', event.target.value)}>
              <option value="">All parent categories</option><option value="root">Root categories</option>
              {options.map((category) => <option key={category.id} value={category.id}>{hierarchyName(category, categoriesById)}</option>)}
            </select>
          </label>
          <button type="submit" className="admin-product-button admin-product-button-muted">Search</button>
        </form>
        <button type="button" className="admin-product-button admin-product-button-primary" onClick={() => onNavigate('/admin/categories/new')}>＋ Add category</button>
      </div>
      <div className="admin-terms-bulk"><div><select aria-label="Bulk actions" value={bulkAction} onChange={(event) => setBulkAction(event.target.value)}><option value="">Bulk actions</option><option value="deactivate">Deactivate</option></select><button type="button" disabled={!selected.length || !bulkAction} onClick={applyBulkAction}>Apply</button></div><span>{pagination.total} items</span></div>

      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading categories…</div>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><strong>Categories couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setError(''); setReload((current) => current + 1) }}>Try again</button></div>}
      {status === 'ready' && items.length === 0 && <div className="admin-product-feedback is-empty"><span aria-hidden="true">▦</span><strong>{pagination.total ? 'No categories match these filters' : 'No categories yet'}</strong><p>{pagination.total ? 'Adjust your search or filters to see categories.' : 'Create a root category or add a child category to begin.'}</p></div>}
      {status === 'ready' && items.length > 0 && (
        <>
          <div className="admin-category-table-wrap">
            <table className="admin-category-table">
              <thead><tr><th><input type="checkbox" aria-label="Select all visible categories" checked={items.length > 0 && selected.length === items.length} onChange={(event) => setSelected(event.target.checked ? items.map((category) => category.id) : [])} /></th><th>Image</th><th>Name</th><th>Description</th><th>Slug</th><th>Parent</th><th>Products</th><th>Status</th><th><span className="admin-category-sr-only">Actions</span></th></tr></thead>
              <tbody>{items.map((category) => (
                <tr key={category.id}>
                  <td><input type="checkbox" aria-label={`Select ${category.name}`} checked={selected.includes(category.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, category.id] : current.filter((id) => id !== category.id))} /></td>
                  <td>{category.image ? <img className="admin-category-thumbnail-placeholder" src={category.image} alt="" loading="lazy" decoding="async" /> : <span className="admin-category-thumbnail-placeholder" aria-hidden="true">▧</span>}</td>
                  <td><span className="admin-category-identity" style={{ '--category-depth': categoryDepth(category, categoriesById) }}><span><strong>{category.name}</strong><small>{category.parentId ? `${hierarchyParentName(category, categoriesById)} · Sub-category` : 'Root category'}</small></span></span></td>
                  <td>{category.description || '—'}</td><td className="admin-category-slug">{category.slug}</td>
                  <td>{category.parent?.name || '— Root —'}</td>
                  <td>{category.productCount}</td>
                  <td><span className={`admin-product-status ${category.isActive ? 'is-active' : 'is-inactive'}`}>{category.isActive ? 'Active' : 'Inactive'}</span></td>
                  <td><span className="admin-product-actions">
                    <button type="button" onClick={() => onNavigate(`/admin/categories/${encodeURIComponent(category.id)}/edit`)}>Edit</button>
                    {category.isActive && <button type="button" className="is-danger" onClick={() => deactivate(category)}>Deactivate</button>}
                  </span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="admin-product-pagination">
            <span>{range}</span>
            <div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div>
          </div>
        </>
      )}
      {confirmationDialog}
    </section>
  )
}

function CategoryForm({ categoryId, options, onNavigate }) {
  const [form, setForm] = useState(EMPTY_CATEGORY)
  const [baseline, setBaseline] = useState(null)
  const [status, setStatus] = useState(categoryId ? 'loading' : 'ready')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!categoryId) return undefined
    let active = true
    getAdminCategory(categoryId)
      .then((category) => {
        if (!active) return
        const values = {
          name: category.name,
          slug: category.slug,
          image: category.image || '',
          description: category.description || '',
          displayType: category.displayType || 'default',
          parentId: category.parentId || '',
          sortOrder: String(category.sortOrder),
          isActive: category.isActive,
        }
        setForm(values)
        setBaseline({
          ...values,
          image: category.image,
          description: category.description || '',
          parentId: category.parentId,
          sortOrder: category.sortOrder,
        })
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [categoryId])

  function update(event) {
    const { name, value, checked, type } = event.target
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  async function submit(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    const values = {
      ...form,
      image: form.image.trim() || null,
      description: form.description.trim() || null,
      displayType: form.displayType,
      parentId: form.parentId || null,
      sortOrder: Number(form.sortOrder),
    }
    const payload = categoryId
      ? Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== baseline[key]))
      : values
    if (categoryId && Object.keys(payload).length === 0) {
      onNavigate('/admin/categories')
      return
    }
    try {
      await saveAdminCategory(categoryId, payload)
      onNavigate('/admin/categories')
    } catch (requestError) {
      setError(requestError.message)
      setStatus('ready')
    }
  }

  if (status === 'loading') return <div className="admin-product-feedback" role="status">Loading category…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Category couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onNavigate('/admin/categories')}>Back to categories</button></div>

  const parentChoices = options.filter((category) => category.id !== categoryId)
  const saving = status === 'saving'
  return (
    <form className="admin-product-form admin-category-form" onSubmit={submit}>
      {error && <div className="admin-product-form-error" role="alert">{error}</div>}
      <div className="admin-category-fields">
        <label className="admin-product-field"><span>Name *</span><input name="name" required minLength="2" maxLength="120" value={form.name} onChange={(event) => {
          const name = event.target.value
          setForm((current) => ({ ...current, name, ...(!categoryId && (!current.slug || current.slug === slugCategoryName(current.name)) ? { slug: slugCategoryName(name) } : {}) }))
        }} /></label>
        <label className="admin-product-field"><span>Slug *</span><input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength="140" value={form.slug} onChange={update} /><small>Lowercase letters, numbers and hyphens; must be unique.</small></label>
        <label className="admin-product-field"><span>Parent category</span><select name="parentId" value={form.parentId} onChange={update}><option value="">No parent — root category</option>{parentChoices.map((category) => <option key={category.id} value={category.id}>{hierarchyName(category, categoriesByIdFromOptions(options))}</option>)}</select><small>Choose a parent to create a nested category, such as Men → Topwear → Polo T-shirts.</small></label>
        <label className="admin-product-field"><span>Description</span><textarea name="description" maxLength="2000" rows="3" value={form.description} onChange={update} /></label>
        <label className="admin-product-field"><span>Display type</span><select name="displayType" value={form.displayType} onChange={update}><option value="default">Default</option><option value="products">Products</option><option value="subcategories">Subcategories</option><option value="both">Both</option></select></label>
        <AdminThumbnailUpload value={form.image} onChange={(image) => setForm((current) => ({ ...current, image }))} disabled={saving} />
        <div className="admin-category-final-fields">
          <label className="admin-product-field"><span>Sort order *</span><input name="sortOrder" type="number" required step="1" min="-2147483648" max="2147483647" value={form.sortOrder} onChange={update} /></label>
          <label className="admin-category-active-field"><input type="checkbox" name="isActive" checked={form.isActive} onChange={update} /><span>Active / visible</span></label>
        </div>
      </div>
      <div className="admin-product-form-actions">
        <button type="button" className="admin-product-button admin-product-button-muted" disabled={saving} onClick={() => onNavigate('/admin/categories')}>Cancel</button>
        <button type="submit" className="admin-product-button admin-product-button-primary" disabled={saving}>{saving ? 'Saving…' : categoryId ? 'Save changes' : 'Add new category'}</button>
      </div>
    </form>
  )
}

function categoriesByIdFromOptions(options) {
  return new Map(options.map((category) => [category.id, category]))
}

function slugCategoryName(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140)
}

export default function AdminCategories({ path, onNavigate }) {
  const [options, setOptions] = useState([])
  const [optionsError, setOptionsError] = useState('')
  const formMatch = path.match(/^\/admin\/categories\/([^/]+)\/edit$/)
  const categoryId = formMatch ? decodeURIComponent(formMatch[1]) : null

  useEffect(() => {
    let active = true
    getAdminCategoryOptions()
      .then((rows) => {
        if (!active) return
        setOptions(rows)
        setOptionsError('')
      })
      .catch((requestError) => { if (active) setOptionsError(requestError.message) })
    return () => { active = false }
  }, [])

  if (optionsError) return <div className="admin-product-feedback is-error" role="alert"><strong>Parent categories couldn’t load</strong><p>{optionsError}</p></div>
  return <div className="admin-category-workspace">
    <div className="admin-category-workspace-form">
      <CategoryForm categoryId={categoryId} options={options} onNavigate={onNavigate} />
    </div>
    <div className="admin-category-workspace-list">
      <CategoryList onNavigate={onNavigate} />
    </div>
  </div>
}
