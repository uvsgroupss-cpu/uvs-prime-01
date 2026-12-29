import { useEffect, useState } from 'react'
import {
  getAdminInventoryMovements,
  getAdminProductCategories,
  listAdminInventory,
  updateAdminInventory,
} from './api/admin-products.api'
import './AdminInventory.css'

function ProductStockRow({ product, onSaved, onNavigate }) {
  const [quantity, setQuantity] = useState(String(product.stock))
  const [note, setNote] = useState('')
  const [status, setStatus] = useState('ready')
  const [error, setError] = useState('')
  const isVariable = product.productType === 'variable'

  async function saveStock(event) {
    event.preventDefault()
    if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(Number(quantity)) || Number(quantity) > 2147483647) {
      setError('Enter a whole-number stock quantity of 0 or more.')
      return
    }
    setStatus('saving')
    setError('')
    try {
      const updated = await updateAdminInventory(
        product.id,
        { stock: Number(quantity), ...(note.trim() ? { note: note.trim() } : {}) },
        crypto.randomUUID(),
      )
      onSaved(updated)
      setQuantity(String(updated.stock))
      setStatus('ready')
    } catch (requestError) {
      setError(requestError.message)
      setStatus('ready')
    }
  }

  return (
    <tr>
      <td data-label="Product">
        <span className="admin-inventory-product">
          <img src={product.image} alt="" loading="lazy" decoding="async" />
          <span><strong>{product.name}</strong><small>{product.slug}</small></span>
        </span>
      </td>
      <td data-label="Category">{product.category?.name || 'Uncategorised'}</td>
      <td data-label="SKU / variants">
        <span className="admin-inventory-unavailable" title="This information is not included in the inventory API response.">Not provided</span>
      </td>
      <td data-label="Price">
        <span className="admin-inventory-unavailable" title="This information is not included in the inventory API response.">Not provided</span>
      </td>
      <td data-label="Stock status">
        <span className={`admin-inventory-stock-status is-${product.stockStatus}`}>
          <span aria-hidden="true" />
          {product.stockStatus === 'in-stock' ? 'In stock' : product.stockStatus === 'low-stock' ? 'Low stock' : 'Out of stock'}
        </span>
      </td>
      <td data-label="Available">
        <span className={`admin-inventory-current${product.stockStatus === 'out-of-stock' ? ' is-empty' : product.stockStatus === 'low-stock' ? ' is-low' : ''}`}>{product.stock}</span>
        {product.stockStatus === 'low-stock' && <small className="admin-inventory-low-note">Below threshold</small>}
      </td>
      <td data-label="Listing status">
        <span className={`admin-product-status ${product.isActive ? 'is-active' : 'is-inactive'}`}>{product.isActive ? 'Active' : 'Inactive'}</span>
        <small className="admin-inventory-product-type">{isVariable ? 'Variable product' : 'Simple product'}</small>
      </td>
      <td data-label="Actions">
        <div className="admin-inventory-row-actions">
          <form className="admin-inventory-adjust" onSubmit={saveStock}>
            <label><span className="admin-inventory-sr-only">New stock quantity for {product.name}</span><input type="number" inputMode="numeric" min="0" max="2147483647" step="1" required value={quantity} onChange={(event) => { setQuantity(event.target.value); setError('') }} /></label>
            <label><span className="admin-inventory-sr-only">Adjustment note for {product.name}</span><input type="text" maxLength="500" placeholder="Reason (optional)" value={note} onChange={(event) => setNote(event.target.value)} /></label>
            <button type="submit" disabled={isVariable || status === 'saving' || Number(quantity) === product.stock} title={isVariable ? 'Variable-product stock is managed on its variants.' : undefined}>{status === 'saving' ? 'Saving…' : 'Update stock'}</button>
            {error && <span className="admin-inventory-row-error" role="alert">{error}</span>}
          </form>
          <button type="button" className="admin-inventory-edit" onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}>Edit product</button>
          {isVariable && <small className="admin-inventory-variant-note">Edit variants to change stock.</small>}
        </div>
      </td>
    </tr>
  )
}

const MOVEMENT_REASONS = {
  opening_balance: 'Opening balance',
  initial_stock: 'Initial stock',
  order_reservation: 'Order reservation',
  reservation_release: 'Reservation release',
  manual_adjustment: 'Manual adjustment',
}

function StockMovementHistory() {
  const [items, setItems] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [filters, setFilters] = useState({ q: '', reason: '', from: '', to: '' })
  const [searchInput, setSearchInput] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    getAdminInventoryMovements(query).then((result) => {
      if (!active) return
      setItems(result.items)
      setPagination(result.pagination)
      setStatus('ready')
      setError('')
    }).catch((requestError) => {
      if (!active) return
      setStatus('error')
      setError(requestError.message)
    })
    return () => { active = false }
  }, [filters, pagination.page, pagination.limit, reload])

  function updateFilter(name, value) {
    setStatus('loading')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: value }))
  }

  function submitSearch(event) {
    event.preventDefault()
    updateFilter('q', searchInput.trim())
  }

  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} movements`
    : '0 movements'

  return (
    <section className="admin-stock-history" aria-busy={status === 'loading'}>
      <form className="admin-stock-history-filters" onSubmit={submitSearch}>
        <label><span className="admin-inventory-sr-only">Search movement history</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Product, SKU, order, or actor" /></label>
        <label><span className="admin-inventory-sr-only">Filter by movement reason</span><select value={filters.reason} onChange={(event) => updateFilter('reason', event.target.value)}><option value="">All reasons</option>{Object.entries(MOVEMENT_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label><span className="admin-inventory-sr-only">From date</span><input type="date" value={filters.from} onChange={(event) => updateFilter('from', event.target.value)} /></label>
        <label><span className="admin-inventory-sr-only">To date</span><input type="date" value={filters.to} onChange={(event) => updateFilter('to', event.target.value)} /></label>
        <button className="admin-inventory-search-button" type="submit">Search</button>
        <button type="button" className="admin-inventory-refresh" onClick={() => { setStatus('loading'); setReload((current) => current + 1) }} disabled={status === 'loading'}>Refresh</button>
      </form>
      {status === 'loading' && <div className="admin-inventory-feedback" role="status"><span className="admin-product-spinner" />Loading stock history…</div>}
      {status === 'error' && <div className="admin-inventory-feedback is-error" role="alert"><strong>Stock history couldn’t load</strong><p>{error}</p><button type="button" className="admin-inventory-retry" onClick={() => { setStatus('loading'); setReload((current) => current + 1) }}>Try again</button></div>}
      {status === 'ready' && !items.length && <div className="admin-inventory-feedback is-empty"><strong>No stock movements found</strong><p>Movements recorded after ledger activation will appear here.</p></div>}
      {status === 'ready' && items.length > 0 && <>
        <div className="admin-inventory-table-wrap">
          <table className="admin-stock-history-table">
            <thead><tr><th>Product / variant</th><th>Before</th><th>Change</th><th>After</th><th>Reason</th><th>Order</th><th>Actor</th><th>Timestamp</th></tr></thead>
            <tbody>{items.map((movement) => {
              const variantName = movement.variant?.attributes && typeof movement.variant.attributes === 'object'
                ? Object.values(movement.variant.attributes).join(' / ')
                : movement.variant?.sku
              return <tr key={movement.id}>
                <td data-label="Product / variant"><strong>{movement.product.name}</strong>{(variantName || movement.variant?.sku) && <small>{variantName || movement.variant.sku}</small>}</td>
                <td data-label="Before">{movement.quantityBefore.toLocaleString('en-IN')}</td>
                <td data-label="Change" className={movement.quantityDelta < 0 ? 'is-negative' : 'is-positive'}>{movement.quantityDelta > 0 ? '+' : ''}{movement.quantityDelta.toLocaleString('en-IN')}</td>
                <td data-label="After">{movement.quantityAfter.toLocaleString('en-IN')}</td>
                <td data-label="Reason"><span className="admin-stock-history-reason">{MOVEMENT_REASONS[movement.reason] || movement.reason}</span>{movement.note && <small>{movement.note}</small>}</td>
                <td data-label="Order">{movement.order?.orderNumber || '—'}</td>
                <td data-label="Actor">{movement.actor?.name || 'System'}{movement.actor?.email && <small>{movement.actor.email}</small>}</td>
                <td data-label="Timestamp">{new Date(movement.createdAt).toLocaleString()}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
        <div className="admin-product-pagination"><span>{range}</span><div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div></div>
      </>}
    </section>
  )
}

export default function AdminInventory({ onNavigate }) {
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [lowStockThreshold, setLowStockThreshold] = useState(null)
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ q: '', categoryId: '', stockStatus: '' })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [view, setView] = useState('inventory')

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    Promise.all([
      listAdminInventory(query),
      getAdminProductCategories(),
    ]).then(([result, categoryRows]) => {
      if (!active) return
      setItems(result.items)
      setPagination(result.pagination)
      setLowStockThreshold(result.lowStockThreshold)
      setCategories(categoryRows)
      setStatus('ready')
      setError('')
    }).catch((requestError) => {
      if (!active) return
      setStatus('error')
      setError(requestError.message)
    })
    return () => { active = false }
  }, [filters, pagination.page, pagination.limit, reload])

  function changeFilter(name, value) {
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: value }))
  }

  function search(event) {
    event.preventDefault()
    const q = searchInput.trim()
    if (q !== filters.q || pagination.page !== 1) changeFilter('q', q)
  }

  function updateItem(updated) {
    setItems((current) => current.map((item) => item.id === updated.id ? updated : item))
  }

  function refresh() {
    setStatus('loading')
    setError('')
    setReload((current) => current + 1)
  }

  const lowStockCount = items.filter((item) => item.stockStatus === 'low-stock').length
  const outOfStockCount = items.filter((item) => item.stockStatus === 'out-of-stock').length
  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} products`
    : '0 products'

  return (
    <section className="admin-inventory" aria-busy={status === 'loading'}>
      <div className="admin-inventory-tabs" role="tablist" aria-label="Inventory views">
        <button type="button" role="tab" aria-selected={view === 'inventory'} onClick={() => setView('inventory')}>Inventory</button>
        <button type="button" role="tab" aria-selected={view === 'history'} onClick={() => setView('history')}>Stock movement history</button>
      </div>
      {view === 'history' ? <StockMovementHistory /> : <>
      <div className="admin-inventory-overview">
        <div className="admin-inventory-overview-heading">
          <div><span className="admin-inventory-kicker">CATALOG OPERATIONS</span><h2>Inventory matrix</h2></div>
          <button type="button" className="admin-inventory-refresh" onClick={refresh} disabled={status === 'loading'}><span aria-hidden="true">↻</span> Refresh</button>
        </div>
        <div className="admin-inventory-metrics" aria-label="Inventory summary">
          <div><span>Matching products</span><strong>{status === 'ready' ? pagination.total.toLocaleString('en-IN') : '—'}</strong></div>
          <div><span>Low stock on this page</span><strong className="is-warning">{status === 'ready' ? lowStockCount.toLocaleString('en-IN') : '—'}</strong></div>
          <div><span>Out of stock on this page</span><strong className="is-danger">{status === 'ready' ? outOfStockCount.toLocaleString('en-IN') : '—'}</strong></div>
        </div>
        <div className="admin-inventory-summary">
          <span className="admin-inventory-summary-indicator" aria-hidden="true" />
          <p>{lowStockThreshold === null ? 'Stock threshold will be shown when inventory loads.' : `Low stock is 1–${lowStockThreshold} units; zero units is out of stock.`}</p>
          <p>Price, SKU, and child-variant details are not returned by the inventory endpoint. Use Edit product for catalog details and variant stock.</p>
        </div>
      </div>
      <div className="admin-inventory-toolbar">
        <form className="admin-inventory-filters" onSubmit={search}>
          <label className="admin-inventory-search"><span className="admin-inventory-sr-only">Search products</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search product name or slug" /></label>
          <label><span className="admin-inventory-sr-only">Filter by category</span><select value={filters.categoryId} onChange={(event) => changeFilter('categoryId', event.target.value)}><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label><span className="admin-inventory-sr-only">Filter by stock status</span><select value={filters.stockStatus} onChange={(event) => changeFilter('stockStatus', event.target.value)}><option value="">All stock statuses</option><option value="in-stock">In stock</option><option value="low-stock">Low stock</option><option value="out-of-stock">Out of stock</option></select></label>
          <button className="admin-inventory-search-button" type="submit">Search</button>
        </form>
      </div>

      {status === 'loading' && <div className="admin-inventory-feedback" role="status"><span className="admin-product-spinner" />Loading inventory…</div>}
      {status === 'error' && <div className="admin-inventory-feedback is-error" role="alert"><strong>Inventory couldn’t load</strong><p>{error}</p><button type="button" className="admin-inventory-retry" onClick={refresh}>Try again</button></div>}
      {status === 'ready' && !items.length && <div className="admin-inventory-feedback is-empty"><span aria-hidden="true">▥</span><strong>{filters.q || filters.categoryId || filters.stockStatus ? 'No products match these filters' : 'No products yet'}</strong><p>{filters.q || filters.categoryId || filters.stockStatus ? 'Adjust your search or inventory filters.' : 'Product stock levels will appear here.'}</p></div>}
      {status === 'ready' && items.length > 0 && <>
        <div className="admin-inventory-table-wrap">
          <table className="admin-inventory-table">
            <thead><tr><th scope="col">Product</th><th scope="col">Category</th><th scope="col">SKU / variants</th><th scope="col">Price</th><th scope="col">Stock status</th><th scope="col">Available</th><th scope="col">Listing status</th><th scope="col">Actions</th></tr></thead>
            <tbody>{items.map((product) => <ProductStockRow key={product.id} product={product} onSaved={updateItem} onNavigate={onNavigate} />)}</tbody>
          </table>
        </div>
        <div className="admin-product-pagination"><span>{range}</span><div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div></div>
      </>}
      </>}
    </section>
  )
}
