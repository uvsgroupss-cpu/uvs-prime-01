import { useEffect, useState } from 'react'
import { getAdminReviewProducts, listAdminReviews, updateAdminReviewStatus } from './api/admin.api'
import './AdminReviews.css'

function formatDate(value) {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function ReviewActions({ review, onStatusChange }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function updateStatus(status) {
    setSaving(true)
    setError('')
    try {
      const updated = await updateAdminReviewStatus(review.id, status)
      onStatusChange(updated)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="admin-review-actions">
      {review.status !== 'approved' && <button type="button" className="is-success" disabled={saving} onClick={() => updateStatus('approved')}>Approve</button>}
      {review.status !== 'rejected' && <button type="button" className="is-danger" disabled={saving} onClick={() => updateStatus('rejected')}>Reject</button>}
      {review.status !== 'pending' && <button type="button" className="is-muted" disabled={saving} onClick={() => updateStatus('pending')}>Set pending</button>}
      {saving && <span className="admin-review-saving">Saving…</span>}
      {error && <span className="admin-review-row-error" role="alert">{error}</span>}
    </div>
  )
}

export default function AdminReviews() {
  const [items, setItems] = useState([])
  const [products, setProducts] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ q: '', productId: '', rating: '', status: '' })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    Promise.all([
      listAdminReviews(query),
      getAdminReviewProducts(),
    ]).then(([result, productRows]) => {
      if (!active) return
      setItems(result.items)
      setPagination(result.pagination)
      setProducts(productRows)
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

  function updateReview(updated) {
    if (filters.status && filters.status !== updated.status) {
      setItems((current) => current.filter((item) => item.id !== updated.id))
      setPagination((current) => ({ ...current, total: Math.max(0, current.total - 1) }))
      return
    }
    setItems((current) => current.map((item) => item.id === updated.id ? updated : item))
  }

  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} reviews`
    : '0 reviews'

  return (
    <section className="admin-reviews">
      <div className="admin-reviews-note"><strong>Moderation states:</strong> Pending reviews are private. Only approved reviews are returned by the public product-review API. Rejected reviews remain available here for reversible moderation.</div>
      <div className="admin-reviews-toolbar">
        <form className="admin-reviews-filters" onSubmit={search}>
          <label className="admin-review-search"><span className="admin-review-sr-only">Search reviews</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search review, product, or customer" /></label>
          <label><span className="admin-review-sr-only">Filter by product</span><select value={filters.productId} onChange={(event) => changeFilter('productId', event.target.value)}><option value="">All products</option>{products.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}</select></label>
          <label><span className="admin-review-sr-only">Filter by rating</span><select value={filters.rating} onChange={(event) => changeFilter('rating', event.target.value)}><option value="">All ratings</option>{[5, 4, 3, 2, 1].map((rating) => <option value={rating} key={rating}>{rating} {rating === 1 ? 'star' : 'stars'}</option>)}</select></label>
          <label><span className="admin-review-sr-only">Filter by moderation status</span><select value={filters.status} onChange={(event) => changeFilter('status', event.target.value)}><option value="">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label>
          <button className="admin-product-button admin-product-button-muted" type="submit">Search</button>
        </form>
      </div>

      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading reviews…</div>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><strong>Reviews couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setReload((current) => current + 1) }}>Try again</button></div>}
      {status === 'ready' && !items.length && <div className="admin-product-feedback is-empty"><span aria-hidden="true">★</span><strong>{filters.q || filters.productId || filters.rating || filters.status ? 'No reviews match these filters' : 'No reviews yet'}</strong><p>{filters.q || filters.productId || filters.rating || filters.status ? 'Adjust the search or filters.' : 'Customer submissions will appear here for moderation.'}</p></div>}
      {status === 'ready' && items.length > 0 && <>
        <div className="admin-review-table-wrap">
          <table className="admin-review-table">
            <thead><tr><th>Product / review</th><th>Customer</th><th>Rating</th><th>Submitted</th><th>Status</th><th>Moderation</th></tr></thead>
            <tbody>{items.map((review) => (
              <tr key={review.id}>
                <td><div className="admin-review-content"><strong>{review.product.name}</strong>{review.title && <b>{review.title}</b>}<p>{review.body}</p></div></td>
                <td>{review.customer.name}</td>
                <td><span className="admin-review-rating" aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}<small>{review.rating}/5</small></span></td>
                <td>{formatDate(review.createdAt)}</td>
                <td><span className={`admin-review-status is-${review.status}`}>{review.status}</span></td>
                <td><ReviewActions review={review} onStatusChange={updateReview} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="admin-product-pagination"><span>{range}</span><div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div></div>
      </>}
    </section>
  )
}
