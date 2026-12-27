import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import {
  getVendorInventory,
  getVendorInventoryMovements,
  updateVendorInventory,
} from '../../api/vendor-inventory.api'
import './VendorInventory.css'

const PAGE_SIZE = 20
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? DATE_FORMATTER.format(date) : 'Not available'
}

function StockEditor({ productId, variantId, stock, onSaved }) {
  const [quantity, setQuantity] = useState(String(stock))
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    const parsedQuantity = Number(quantity)
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity < 0) {
      setError('Enter a non-negative whole number.')
      return
    }
    if (!note.trim()) {
      setError('Add a short reason for this stock adjustment.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await updateVendorInventory(productId, parsedQuantity, note.trim(), variantId)
      onSaved()
    } catch (requestError) {
      setError(requestError.message || 'Stock could not be updated.')
      setSaving(false)
    }
  }

  return (
    <form className="vendor-inventory-editor" onSubmit={submit}>
      <label>
        <span className="vendor-inventory-visually-hidden">New stock quantity</span>
        <input
          type="number"
          min="0"
          max="2147483647"
          step="1"
          inputMode="numeric"
          value={quantity}
          disabled={saving}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </label>
      <label>
        <span className="vendor-inventory-visually-hidden">Reason for adjustment</span>
        <input
          type="text"
          maxLength="500"
          placeholder="Reason for adjustment"
          value={note}
          disabled={saving}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <button type="submit" className="vendor-workspace-button" disabled={saving}>
        {saving ? 'Saving…' : 'Save stock'}
      </button>
      {error && <span className="vendor-inventory-error" role="alert">{error}</span>}
    </form>
  )
}

export default function VendorInventory({ locationSearch = '' }) {
  const [view, setView] = useState('inventory')
  const [items, setItems] = useState([])
  const [movements, setMovements] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState(() => {
    const stockStatus = new URLSearchParams(locationSearch).get('stockStatus')
    return { q: '', stockStatus: ['low-stock', 'out-of-stock', 'in-stock'].includes(stockStatus) ? stockStatus : '' }
  })
  const [movementFilters, setMovementFilters] = useState({ q: '', reason: '', from: '', to: '' })
  const [submittedFilters, setSubmittedFilters] = useState(() => {
    const stockStatus = new URLSearchParams(locationSearch).get('stockStatus')
    return { q: '', stockStatus: ['low-stock', 'out-of-stock', 'in-stock'].includes(stockStatus) ? stockStatus : '' }
  })
  const [submittedMovementFilters, setSubmittedMovementFilters] = useState({ q: '', reason: '', from: '', to: '' })
  const [lowStockThreshold, setLowStockThreshold] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    const request = view === 'inventory'
      ? getVendorInventory({ ...submittedFilters, page, limit: PAGE_SIZE })
      : getVendorInventoryMovements({ ...submittedMovementFilters, page, limit: PAGE_SIZE })
    request.then((result) => {
      if (!active) return
      if (!Array.isArray(result?.items) || !result.pagination) {
        setError('The inventory service returned an invalid response.')
        setStatus('error')
        return
      }
      if (view === 'inventory') {
        setItems(result.items)
        setLowStockThreshold(result.lowStockThreshold)
      } else {
        setMovements(result.items)
      }
      setPagination(result.pagination)
      setStatus('ready')
    }).catch((requestError) => {
      if (!active) return
      setError(requestError.message || 'Inventory could not be loaded.')
      setStatus('error')
    })
    return () => { active = false }
  }, [page, reload, submittedFilters, submittedMovementFilters, view])

  function refresh() {
    setStatus('loading')
    setError('')
    setReload((value) => value + 1)
  }

  function applyFilters(event) {
    event.preventDefault()
    setPage(1)
    setStatus('loading')
    setError('')
    if (view === 'inventory') setSubmittedFilters(filters)
    else setSubmittedMovementFilters(movementFilters)
  }

  function changePage(nextPage) {
    setStatus('loading')
    setError('')
    setPage(nextPage)
  }

  function changeView(nextView) {
    setPage(1)
    setStatus('loading')
    setError('')
    setView(nextView)
  }

  if (!apiConfigured) {
    return <main className="vendor-workspace"><p className="vendor-workspace-error" role="alert">The vendor service is not connected right now.</p></main>
  }

  return (
    <main className="vendor-workspace vendor-inventory">
      <header className="vendor-workspace-header vendor-product-list-header">
        <div>
          <span className="vendor-workspace-eyebrow">STOCK CONTROL</span>
          <h1>Inventory</h1>
          <p>Review stock availability and record changes for products owned by your vendor account.</p>
        </div>
        <button type="button" className="vendor-workspace-link" onClick={refresh} disabled={status === 'loading'}>Refresh</button>
      </header>

      <nav className="vendor-inventory-tabs" aria-label="Inventory views">
        <button type="button" aria-current={view === 'inventory' ? 'page' : undefined} onClick={() => changeView('inventory')}>Stock levels</button>
        <button type="button" aria-current={view === 'movements' ? 'page' : undefined} onClick={() => changeView('movements')}>Movement history</button>
      </nav>

      {view === 'inventory' ? (
        <form className="vendor-inventory-filters" onSubmit={applyFilters}>
          <label>Search products
            <input maxLength="120" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
          </label>
          <label>Availability
            <select value={filters.stockStatus} onChange={(event) => setFilters({ ...filters, stockStatus: event.target.value })}>
              <option value="">All stock levels</option>
              <option value="in-stock">In stock</option>
              <option value="low-stock">Low stock</option>
              <option value="out-of-stock">Out of stock</option>
            </select>
          </label>
          <button type="submit" className="vendor-workspace-button">Apply filters</button>
        </form>
      ) : (
        <form className="vendor-inventory-filters vendor-inventory-movement-filters" onSubmit={applyFilters}>
          <label>Search
            <input maxLength="120" value={movementFilters.q} onChange={(event) => setMovementFilters({ ...movementFilters, q: event.target.value })} />
          </label>
          <label>Movement type
            <select value={movementFilters.reason} onChange={(event) => setMovementFilters({ ...movementFilters, reason: event.target.value })}>
              <option value="">All types</option>
              <option value="opening_balance">Opening balance</option>
              <option value="initial_stock">Initial stock</option>
              <option value="order_reservation">Order reservation</option>
              <option value="reservation_release">Reservation release</option>
              <option value="manual_adjustment">Manual adjustment</option>
            </select>
          </label>
          <label>From
            <input type="date" value={movementFilters.from} onChange={(event) => setMovementFilters({ ...movementFilters, from: event.target.value })} />
          </label>
          <label>To
            <input type="date" value={movementFilters.to} onChange={(event) => setMovementFilters({ ...movementFilters, to: event.target.value })} />
          </label>
          <button type="submit" className="vendor-workspace-button">Apply filters</button>
        </form>
      )}

      {notice && <p className="vendor-workspace-notice" role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Loading inventory…</p>}
      {status === 'error' && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-workspace-button" onClick={refresh}>Try again</button>
        </div>
      )}

      {status === 'ready' && view === 'inventory' && items.length === 0 && (
        <section className="vendor-product-empty" role="status">
          <h2>No inventory items found</h2>
          <p>Try changing the filters or add products to your vendor catalogue.</p>
        </section>
      )}
      {status === 'ready' && view === 'inventory' && items.length > 0 && (
        <>
          {Number.isInteger(lowStockThreshold) && <p className="vendor-inventory-threshold">Low stock: {lowStockThreshold} units or fewer</p>}
          <div className="vendor-inventory-table-wrap">
            <table className="vendor-inventory-table">
              <thead><tr><th scope="col">Product</th><th scope="col">Availability</th><th scope="col">Stock</th><th scope="col">Adjust stock</th></tr></thead>
              <tbody>
                {items.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.name}</strong>
                      <span>{product.category?.name || 'Uncategorized'} · {product.status}</span>
                    </td>
                    <td><span className={`vendor-inventory-status is-${product.stockStatus}`}>{product.stockStatus.replaceAll('-', ' ')}</span></td>
                    <td>
                      {product.productType === 'variable'
                        ? <div className="vendor-inventory-variants">{product.variants.map((variant) => (
                          <div key={variant.id}>
                            <strong>{variant.sku}</strong><span>{variant.stock} units</span>
                            <span className={`vendor-inventory-status is-${variant.stockStatus}`}>{variant.stockStatus.replaceAll('-', ' ')}</span>
                          </div>
                        ))}</div>
                        : `${product.stock} units`}
                    </td>
                    <td>
                      {product.productType === 'variable'
                        ? <div className="vendor-inventory-variants">{product.variants.map((variant) => (
                          <div key={variant.id}>
                            <strong>{variant.sku}</strong>
                            <StockEditor key={`${variant.id}-${variant.stock}`} productId={product.id} variantId={variant.id} stock={variant.stock} onSaved={() => { setNotice('Stock levels were saved. See movement history for recorded changes.'); refresh() }} />
                          </div>
                        ))}</div>
                        : <StockEditor key={`${product.id}-${product.stock}`} productId={product.id} stock={product.stock} onSaved={() => { setNotice('Stock levels were saved. See movement history for recorded changes.'); refresh() }} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {status === 'ready' && view === 'movements' && movements.length === 0 && (
        <section className="vendor-product-empty" role="status"><h2>No stock movements found</h2><p>Stock adjustments and order reservations will appear here.</p></section>
      )}
      {status === 'ready' && view === 'movements' && movements.length > 0 && (
        <div className="vendor-inventory-table-wrap">
          <table className="vendor-inventory-table vendor-inventory-movement-table">
            <thead><tr><th scope="col">Date</th><th scope="col">Product</th><th scope="col">Change</th><th scope="col">Reason</th><th scope="col">Order</th><th scope="col">Responsible</th></tr></thead>
            <tbody>{movements.map((movement) => (
              <tr key={movement.id}>
                <td>{formatDate(movement.createdAt)}</td>
                <td><strong>{movement.product?.name || 'Product'}</strong>{movement.variant?.sku && <span>{movement.variant.sku}</span>}</td>
                <td>{movement.quantityBefore} → {movement.quantityAfter} ({movement.quantityDelta > 0 ? '+' : ''}{movement.quantityDelta})</td>
                <td>{movement.reason.replaceAll('_', ' ')}{movement.note && <span>{movement.note}</span>}</td>
                <td>{movement.order?.orderNumber || '—'}</td>
                <td>{movement.responsible}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {status === 'ready' && pagination.pages > 1 && (
        <nav className="vendor-product-pagination" aria-label="Inventory pages">
          <span>{pagination.total} records</span>
          <div>
            <button type="button" className="vendor-workspace-link" disabled={page <= 1} onClick={() => changePage(Math.max(1, page - 1))}>Previous</button>
            <span>Page {pagination.page} of {pagination.pages}</span>
            <button type="button" className="vendor-workspace-link" disabled={page >= pagination.pages} onClick={() => changePage(page + 1)}>Next</button>
          </div>
        </nav>
      )}
    </main>
  )
}
