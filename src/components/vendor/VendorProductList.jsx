import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorProducts } from '../../api/vendor-products.api'
import VendorProductForm from './VendorProductForm'
import './VendorProducts.css'

const PAGE_SIZE = 20
const PRICE_FORMATTER = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })

export default function VendorProductList({ navigate }) {
  const [products, setProducts] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editingProduct, setEditingProduct] = useState(null)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorProducts({ page, limit: PAGE_SIZE })
      .then((result) => {
        if (!active) return
        if (!Array.isArray(result?.items) || !result.pagination) {
          setError('The vendor service returned an invalid response.')
          setStatus('error')
          return
        }
        setProducts(result.items)
        setPagination(result.pagination)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Your products could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [page, reload])

  function reloadProducts() {
    setError('')
    setStatus('loading')
    setReload((current) => current + 1)
  }

  function openCreateForm() {
    setEditingProduct(null)
    setShowForm(true)
  }

  function openEditForm(product) {
    setEditingProduct(product)
    setShowForm(true)
  }

  function handleSaved(product) {
    setShowForm(false)
    setNotice(`${product.name} ${editingProduct ? 'was updated' : 'was added as a draft'}.`)
    setStatus('loading')
    setError('')
    setReload((current) => current + 1)
  }

  function changePage(nextPage) {
    setStatus('loading')
    setError('')
    setPage(nextPage)
  }

  if (!apiConfigured) {
    return <main className="vendor-workspace"><p className="vendor-workspace-error" role="alert">The vendor service is not connected right now.</p></main>
  }

  if (showForm) {
    return (
      <main className="vendor-workspace">
        <VendorProductForm
          key={editingProduct?.id || 'new-product'}
          product={editingProduct}
          onCancel={() => setShowForm(false)}
          onSaved={handleSaved}
        />
      </main>
    )
  }

  return (
    <main className="vendor-workspace">
      <header className="vendor-workspace-header vendor-product-list-header">
        <div>
          <span className="vendor-workspace-eyebrow">YOUR CATALOGUE</span>
          <h1>Products</h1>
          <p>Manage product details and inventory for your vendor catalogue.</p>
        </div>
        <div className="vendor-product-list-actions">
          <button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/inventory')}>Manage inventory</button>
          <button type="button" className="vendor-workspace-button" onClick={openCreateForm}>Add product</button>
        </div>
      </header>

      {notice && <p className="vendor-workspace-notice" role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Loading your products…</p>}
      {status === 'error' && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/apply')}>Vendor applications</button>
          <button type="button" className="vendor-workspace-button" onClick={reloadProducts}>Try again</button>
        </div>
      )}
      {status === 'ready' && products.length === 0 && (
        <section className="vendor-product-empty" role="status">
          <h2>No products yet</h2>
          <p>Add your first product to start building your vendor catalogue.</p>
          <button type="button" className="vendor-workspace-button" onClick={openCreateForm}>Add product</button>
        </section>
      )}
      {status === 'ready' && products.length > 0 && (
        <>
          <div className="vendor-product-grid">
            {products.map((product) => (
              <article className="vendor-product-card" key={product.id}>
                <img src={product.image} alt="" loading="lazy" />
                <div className="vendor-product-card-content">
                  <div className="vendor-product-card-heading">
                    <h2>{product.name}</h2>
                    <span className={`vendor-product-status vendor-product-status-${product.status}`}>{product.status}</span>
                  </div>
                  <p>{product.brand || 'No brand'} · {product.stock} in stock</p>
                  <strong>{PRICE_FORMATTER.format(product.price)}</strong>
                  {!product.isActive && <span className="vendor-product-draft-note">Not visible to customers</span>}
                  <button type="button" className="vendor-workspace-link" onClick={() => openEditForm(product)}>Edit product</button>
                </div>
              </article>
            ))}
          </div>
          <nav className="vendor-product-pagination" aria-label="Vendor product pages">
            <span>{pagination.total} {pagination.total === 1 ? 'product' : 'products'}</span>
            <div>
              <button type="button" className="vendor-workspace-link" disabled={page <= 1 || status === 'loading'} onClick={() => changePage(Math.max(1, page - 1))}>Previous</button>
              <span>Page {pagination.page || page} of {Math.max(1, pagination.pages || 1)}</span>
              <button type="button" className="vendor-workspace-link" disabled={page >= pagination.pages || status === 'loading'} onClick={() => changePage(page + 1)}>Next</button>
            </div>
          </nav>
        </>
      )}
    </main>
  )
}
