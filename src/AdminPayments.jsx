import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getAdminEmailOutcomeReview,
  getAdminOutboxManualReview,
  getAdminPaymentReconciliation,
  listAdminPayments,
  reconcileAdminPaymentAttempt,
  reprocessAdminWebhook,
} from './api/admin-orders.api'
import './AdminOrders.css'

const PAYMENT_METHODS = [
  ['cod', 'Cash on delivery'],
  ['online', 'Online'],
]

const PAYMENT_OPTIONS = [
  ['pending', 'Pending'],
  ['processing', 'Processing'],
  ['paid', 'Paid'],
  ['failed', 'Failed'],
  ['cancelled', 'Cancelled'],
  ['refunded', 'Refunded'],
]
const EMAIL_OUTCOME_LIMIT = 10
const PROVIDER_ORDER_ID_PATTERN = /^order_[A-Za-z0-9_-]{1,72}$/

function currency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

function label(value) {
  if (!value) return '—'
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function badgeClass(value, kind = 'payment') {
  if (!value) return 'admin-order-badge payment-unknown'
  const normalized = value.toLowerCase()
  if (kind === 'payment') {
    if (normalized === 'paid') return 'admin-order-badge payment-paid'
    if (normalized === 'pending' || normalized === 'processing') return 'admin-order-badge payment-pending'
    if (normalized === 'failed') return 'admin-order-badge payment-failed'
    if (normalized === 'refunded' || normalized === 'cancelled') return 'admin-order-badge payment-cancelled'
  }
  return 'admin-order-badge payment-pending'
}

function SummaryCard({ title, value, hint, tone = 'blue' }) {
  return (
    <article className="admin-analytics-metric">
      <span className={`admin-analytics-metric-mark is-${tone}`} aria-hidden="true" />
      <div>
        <span>{title}</span>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </div>
    </article>
  )
}

export default function AdminPayments({ onNavigate }) {
  const [page, setPage] = useState(1)
  const [limit] = useState(10)
  const [methodFilter, setMethodFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loadRequestKey, setLoadRequestKey] = useState(null)
  const [summary, setSummary] = useState(null)
  const [items, setItems] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [paymentsRetryKey, setPaymentsRetryKey] = useState(0)
  const [reconciliation, setReconciliation] = useState(null)
  const [reconciliationError, setReconciliationError] = useState('')
  const [reconciliationSuccess, setReconciliationSuccess] = useState('')
  const [reconciliationAccess, setReconciliationAccess] = useState('checking')
  const [reconciliationLoading, setReconciliationLoading] = useState(false)
  const [reprocessingEvent, setReprocessingEvent] = useState('')
  const [reconcilingAttempt, setReconcilingAttempt] = useState('')
  const [providerOrderDrafts, setProviderOrderDrafts] = useState({})
  const [verifiedReconciliationAttempts, setVerifiedReconciliationAttempts] = useState({})
  const [emailOutcomeItems, setEmailOutcomeItems] = useState([])
  const [emailOutcomePagination, setEmailOutcomePagination] = useState({ page: 1, limit: EMAIL_OUTCOME_LIMIT, total: 0, pages: 0 })
  const [emailOutcomeStatus, setEmailOutcomeStatus] = useState('idle')
  const [emailOutcomeError, setEmailOutcomeError] = useState('')
  const [manualReviewItems, setManualReviewItems] = useState([])
  const [manualReviewPagination, setManualReviewPagination] = useState({ page: 1, limit: EMAIL_OUTCOME_LIMIT, total: 0, pages: 0 })
  const [manualReviewStatus, setManualReviewStatus] = useState('idle')
  const reconciliationRequest = useRef(null)

  const params = useMemo(() => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (methodFilter) query.set('method', methodFilter)
    if (statusFilter) query.set('status', statusFilter)
    if (search.trim()) query.set('q', search.trim())
    return query.toString()
  }, [page, limit, methodFilter, statusFilter, search])
  const requestKey = `${params}:${paymentsRetryKey}`

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    listAdminPayments(params, { signal: controller.signal })
      .then((result) => {
        if (!active) return
        setSummary(result.summary || null)
        setItems(result.items || [])
        setPagination(result.pagination || { page, limit, total: 0, pages: 0 })
        setLoadRequestKey(requestKey)
        setError('')
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setLoadRequestKey(requestKey)
        setStatus('error')
        setError(requestError.message)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [params, page, limit, paymentsRetryKey, requestKey])

  const requestStatus = loadRequestKey === requestKey ? status : 'loading'
  const requestError = loadRequestKey === requestKey ? error : ''

  const loadEmailOutcomeReview = useCallback(async (nextPage = 1) => {
    setEmailOutcomeStatus('loading')
    setEmailOutcomeError('')
    try {
      const result = await getAdminEmailOutcomeReview(nextPage, EMAIL_OUTCOME_LIMIT)
      setEmailOutcomeItems(result.items || [])
      setEmailOutcomePagination(result.pagination || { page: nextPage, limit: EMAIL_OUTCOME_LIMIT, total: 0, pages: 0 })
      setEmailOutcomeStatus('ready')
    } catch (requestError) {
      setEmailOutcomeItems([])
      setEmailOutcomeError(requestError.message || 'Email outcomes could not be loaded.')
      setEmailOutcomeStatus('error')
    }
  }, [])

  const loadManualReview = useCallback(async (nextPage = 1) => {
    setManualReviewStatus('loading')
    try {
      const result = await getAdminOutboxManualReview(nextPage, EMAIL_OUTCOME_LIMIT)
      setManualReviewItems(result.items || [])
      setManualReviewPagination(result.pagination || { page: nextPage, limit: EMAIL_OUTCOME_LIMIT, total: 0, pages: 0 })
      setManualReviewStatus('ready')
    } catch {
      setManualReviewItems([])
      setManualReviewStatus('error')
    }
  }, [])

  const loadReconciliation = useCallback(async (refreshAfterCurrent = false) => {
    if (reconciliationRequest.current) {
      if (!refreshAfterCurrent) return reconciliationRequest.current
      await reconciliationRequest.current
    }
    if (reconciliationRequest.current) return reconciliationRequest.current
    setReconciliationLoading(true)
    const request = (async () => {
      try {
        const result = await getAdminPaymentReconciliation()
        setReconciliation(result)
        setReconciliationAccess('enabled')
        setReconciliationError('')
        await Promise.all([loadEmailOutcomeReview(), loadManualReview()])
      } catch (requestError) {
        if (requestError.status === 403) {
          setReconciliation(null)
          setReconciliationError('')
          setReconciliationAccess('disabled')
          setEmailOutcomeItems([])
          setEmailOutcomeStatus('idle')
          setEmailOutcomeError('')
          setManualReviewItems([])
          setManualReviewStatus('idle')
          return
        }
        setReconciliationAccess('error')
        setReconciliationError(requestError.message)
      } finally {
        reconciliationRequest.current = null
        setReconciliationLoading(false)
      }
    })()
    reconciliationRequest.current = request
    return request
  }, [loadEmailOutcomeReview, loadManualReview])

  useEffect(() => {
    loadReconciliation()
  }, [loadReconciliation])

  async function reprocessWebhook(eventId) {
    setReprocessingEvent(eventId)
    setReconciliationError('')
    try {
      await reprocessAdminWebhook(eventId)
      await loadReconciliation(true)
    } catch (requestError) {
      setReconciliationError(requestError.message)
    } finally {
      setReprocessingEvent('')
    }
  }

  async function attachProviderOrder(attemptId) {
    const providerOrderId = providerOrderDrafts[attemptId] || ''
    if (!verifiedReconciliationAttempts[attemptId] || !PROVIDER_ORDER_ID_PATTERN.test(providerOrderId)) return
    setReconcilingAttempt(attemptId)
    setReconciliationError('')
    setReconciliationSuccess('')
    try {
      await reconcileAdminPaymentAttempt(attemptId, {
        providerOrderId,
        operatorConfirmed: true,
      })
      setProviderOrderDrafts((current) => ({ ...current, [attemptId]: '' }))
      setVerifiedReconciliationAttempts((current) => ({ ...current, [attemptId]: false }))
      setReconciliationSuccess('Provider order ID attached. The payment remains unresolved and must be independently verified.')
      await loadReconciliation(true)
    } catch (requestError) {
      setReconciliationError(requestError.message || 'The provider order ID could not be reconciled.')
    } finally {
      setReconcilingAttempt('')
    }
  }

  if (!summary && requestStatus === 'loading') {
    return <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading payment overview…</div>
  }

  return (
    <section className="admin-orders">
      {requestError && <div className="admin-product-feedback is-error" role="alert"><strong>Payments couldn’t load</strong><p>{requestError}</p><button type="button" className="admin-product-button admin-product-button-muted" disabled={requestStatus === 'loading'} onClick={() => setPaymentsRetryKey((current) => current + 1)}>Retry payments</button></div>}
      {reconciliationError && (
        <div className="admin-product-feedback is-error" role="alert">
          <strong>Payment reconciliation needs attention</strong>
          <p>{reconciliationError}</p>
          <button type="button" className="admin-product-button admin-product-button-muted" disabled={reconciliationLoading} onClick={loadReconciliation}>{reconciliationLoading ? 'Retrying…' : 'Retry reconciliation'}</button>
        </div>
      )}
      {reconciliationSuccess && <div className="admin-product-feedback" role="status">{reconciliationSuccess}</div>}

      {reconciliationAccess === 'enabled' && reconciliation && (
        <section className="admin-order-panel" aria-labelledby="payment-reconciliation-heading" style={{ marginBottom: '1rem' }}>
          <div className="admin-order-panel-heading">
            <div>
              <h3 id="payment-reconciliation-heading">Payment reconciliation</h3>
              <p>Uncertain attempts and verified callback or webhook evidence. Authorized payments remain unpaid until capture is confirmed. Raw payloads and credentials are not shown.</p>
            </div>
            <span>{reconciliation.environment || 'Environment unavailable'}</span>
          </div>
          {reconciliation.attempts.length > 0 && (
            <div className="admin-product-feedback" role="status">
              <strong>Payment operations requiring review</strong>
              {reconciliation.attempts.map((attempt) => (
                <p key={attempt.id}>
                  {attempt.order?.orderNumber || 'Unclassified order'} — {attempt.status === 'authorized' ? 'Authorized — awaiting capture' : label(attempt.status)}
                  {' '}({label(attempt.providerEnvironment || 'environment unknown')}, {currency(attempt.amount)})
                </p>
              ))}
            </div>
          )}
          {reconciliation.staleCreatingAttempts?.length > 0 && (
            <div className="admin-payment-reconciliation-list">
              <h4>Stale Razorpay orders missing a saved provider ID</h4>
              <p>
                Only continue after independently verifying the Razorpay order against the UVS Prime receipt/order number,
                amount, currency, and the correct Test or Live environment. This action does not verify payment or mark an order paid.
              </p>
              {reconciliation.staleCreatingAttempts.map((attempt) => {
                const providerOrderId = providerOrderDrafts[attempt.id] || ''
                const verified = verifiedReconciliationAttempts[attempt.id] === true
                const validProviderOrderId = PROVIDER_ORDER_ID_PATTERN.test(providerOrderId)
                return (
                  <form
                    key={attempt.id}
                    className="admin-payment-reconciliation-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void attachProviderOrder(attempt.id)
                    }}
                  >
                    <strong>
                      {attempt.order?.orderNumber || 'Order unavailable'} — {currency(attempt.amount)} {attempt.currency}
                    </strong>
                    <small>
                      {label(attempt.providerEnvironment)} · creation started {new Intl.DateTimeFormat('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(attempt.creationStartedAt))}
                    </small>
                    <label>
                      Externally confirmed Razorpay order ID
                      <input
                        type="text"
                        autoComplete="off"
                        required
                        maxLength={78}
                        pattern="order_[A-Za-z0-9_-]{1,72}"
                        value={providerOrderId}
                        aria-label={`Razorpay order ID for ${attempt.order?.orderNumber || 'this order'}`}
                        onChange={(event) => {
                          const value = event.target.value
                          setProviderOrderDrafts((current) => ({ ...current, [attempt.id]: value }))
                          setVerifiedReconciliationAttempts((current) => ({ ...current, [attempt.id]: false }))
                        }}
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={verified}
                        onChange={(event) => setVerifiedReconciliationAttempts((current) => ({
                          ...current,
                          [attempt.id]: event.target.checked,
                        }))}
                      />
                      I independently verified the order ID, receipt/order number, amount, currency, and environment.
                    </label>
                    <button
                      type="submit"
                      className="admin-product-button admin-product-button-muted"
                      disabled={!verified || !validProviderOrderId || reconcilingAttempt === attempt.id}
                    >
                      {reconcilingAttempt === attempt.id ? 'Reconciling…' : 'Attach ID; keep payment unresolved'}
                    </button>
                  </form>
                )
              })}
            </div>
          )}
          {reconciliation.callbackConflicts?.length > 0 && (
            <div className="admin-order-table-wrap">
              <h4>Verified callback conflicts requiring manual review</h4>
              <table className="admin-order-table">
                <thead>
                  <tr><th>Order</th><th>Payment ID</th><th>Provider order</th><th>Amount</th><th>Environment</th><th>Reason</th></tr>
                </thead>
                <tbody>
                  {reconciliation.callbackConflicts.map((conflict) => (
                    <tr key={conflict.id}>
                      <td>{conflict.orderNumber}</td>
                      <td>{conflict.paymentId || 'Unavailable'}</td>
                      <td>{conflict.providerOrderId || 'Unavailable'}</td>
                      <td>{conflict.amount === null ? 'Unavailable' : currency(conflict.amount)}</td>
                      <td>{label(conflict.environment || 'unknown')}</td>
                      <td><small>{conflict.reason}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {reconciliation.events.length > 0 ? (
            <div className="admin-order-table-wrap">
              <table className="admin-order-table">
                <thead>
                  <tr><th>Event type</th><th>Environment</th><th>State</th><th>Received</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {reconciliation.events.map((event) => (
                    <tr key={event.id}>
                      <td>{label(event.eventType)}</td>
                      <td>{label(event.providerEnvironment || 'unknown')}</td>
                      <td>
                        <span className={badgeClass(event.processingStatus)}>{label(event.processingStatus)}</span>
                        {event.unmatchedReason && <small>{event.unmatchedReason}</small>}
                      </td>
                      <td>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.receivedAt))}</td>
                      <td>
                        {['received', 'unmatched'].includes(event.processingStatus)
                          && event.providerEnvironment === reconciliation.environment
                          ? (
                            <button
                              type="button"
                              className="admin-product-button admin-product-button-muted"
                              disabled={reprocessingEvent === event.id}
                              onClick={() => reprocessWebhook(event.id)}
                            >
                              {reprocessingEvent === event.id ? 'Checking…' : 'Recheck exact order match'}
                            </button>
                          )
                          : 'Manual review'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : reconciliation.attempts.length === 0 && !reconciliation.callbackConflicts?.length ? (
            <p>No unresolved payment operations or webhook events.</p>
          ) : null}
          <p>Rechecking uses only the signed event’s exact provider order ID in this environment. It never assigns an event to an order by customer, amount, or timing.</p>
          <section aria-labelledby="email-outcome-review-heading">
            <div className="admin-order-panel-heading">
              <div>
                <h3 id="email-outcome-review-heading">Email delivery outcomes</h3>
                <p>Payment notifications whose delivery result is unknown. This queue is read-only and contains sanitized outcome metadata.</p>
              </div>
              <span>Last 90 days</span>
            </div>
            {emailOutcomeStatus === 'loading' && <p role="status">Loading email outcomes…</p>}
            {emailOutcomeStatus === 'error' && <p role="alert">{emailOutcomeError}</p>}
            {emailOutcomeStatus === 'ready' && emailOutcomeItems.length === 0 && (
              <p>No payment notification outcomes require review in the last 90 days.</p>
            )}
            {emailOutcomeStatus === 'ready' && emailOutcomeItems.length > 0 && (
              <>
                <div className="admin-order-table-wrap">
                  <table className="admin-order-table">
                    <thead>
                      <tr><th>Order</th><th>Notification</th><th>Status</th><th>Attempts</th><th>Outcome</th><th>Updated</th></tr>
                    </thead>
                    <tbody>
                      {emailOutcomeItems.map((item) => (
                        <tr key={item.id}>
                          <td>{item.orderNumber || 'Unlinked order'}</td>
                          <td>{label(item.eventType)}</td>
                          <td><span className={badgeClass(item.status)}>{label(item.status)}</span></td>
                          <td>{item.attempts}</td>
                          <td>{item.outcomeCode}</td>
                          <td>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.updatedAt))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {emailOutcomePagination.pages > 1 && (
                  <div className="admin-product-pagination" style={{ marginTop: '1rem' }}>
                    <span>{emailOutcomePagination.total} email outcomes</span>
                    <div>
                      <button type="button" disabled={emailOutcomePagination.page <= 1 || emailOutcomeStatus === 'loading'} onClick={() => loadEmailOutcomeReview(emailOutcomePagination.page - 1)}>Previous</button>
                      <span>Page {emailOutcomePagination.page} of {emailOutcomePagination.pages}</span>
                      <button type="button" disabled={emailOutcomePagination.page >= emailOutcomePagination.pages || emailOutcomeStatus === 'loading'} onClick={() => loadEmailOutcomeReview(emailOutcomePagination.page + 1)}>Next</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
          <section aria-labelledby="outbox-manual-review-heading">
            <div className="admin-order-panel-heading">
              <div>
                <h3 id="outbox-manual-review-heading">Payment follow-up events requiring manual review</h3>
                <p>Provider delivery or shipment creation may have occurred. Do not replay without independently verified evidence.</p>
              </div>
              <span>Last 90 days</span>
            </div>
            {manualReviewStatus === 'loading' && <p role="status">Loading events requiring manual review…</p>}
            {manualReviewStatus === 'error' && <p role="alert">The manual-review queue could not be loaded.</p>}
            {manualReviewStatus === 'ready' && manualReviewItems.length === 0 && (
              <p>No payment follow-up events require manual review in the last 90 days.</p>
            )}
            {manualReviewStatus === 'ready' && manualReviewItems.length > 0 && (
              <>
                <div className="admin-order-table-wrap">
                  <table className="admin-order-table">
                    <thead>
                      <tr><th>Event reference</th><th>Category</th><th>Event</th><th>Last safe error code</th><th>Status</th><th>Created</th></tr>
                    </thead>
                    <tbody>
                      {manualReviewItems.map((item) => (
                        <tr key={item.id}>
                          <td>{item.id}</td>
                          <td>{label(item.category)}</td>
                          <td>{label(item.eventType)}</td>
                          <td>{item.lastErrorCode}</td>
                          <td>{item.manualReviewStatus}</td>
                          <td>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.createdAt))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {manualReviewPagination.pages > 1 && (
                  <div className="admin-product-pagination" style={{ marginTop: '1rem' }}>
                    <span>{manualReviewPagination.total} events requiring manual review</span>
                    <div>
                      <button type="button" disabled={manualReviewPagination.page <= 1 || manualReviewStatus === 'loading'} onClick={() => loadManualReview(manualReviewPagination.page - 1)}>Previous</button>
                      <span>Page {manualReviewPagination.page} of {manualReviewPagination.pages}</span>
                      <button type="button" disabled={manualReviewPagination.page >= manualReviewPagination.pages || manualReviewStatus === 'loading'} onClick={() => loadManualReview(manualReviewPagination.page + 1)}>Next</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </section>
      )}

      {summary && (
        <>
        <p className="admin-summary-scope-note">Store-wide payment summary; filters below only affect the orders table.</p>
        <div className="admin-analytics-metric-grid" style={{ marginBottom: '1rem' }}>
          <SummaryCard title="Recognized revenue" value={currency(summary.totalCollectedRevenue)} hint="Includes delivered COD; cash settlement not verified" tone="green" />
          <SummaryCard title="Online paid orders" value={summary.onlinePaidOrders} hint="Successful digital payments" tone="blue" />
          <SummaryCard title="COD orders" value={summary.codOrders} hint="Cash on delivery" tone="amber" />
          <SummaryCard title="Orders with pending payments" value={summary.pendingPayments} hint="Order count; awaiting settlement" tone="navy" />
          <SummaryCard title="Failed payment attempts" value={summary.failedPaymentAttempts} hint="Needs review" tone="red" />
          <SummaryCard title="Orders flagged refunded / cancelled" value={summary.refundedCancelled} hint="Status flags; refund settlement not verified" tone="gold" />
          <SummaryCard title="Provider mode" value={summary.providerMode || 'Unavailable'} hint={summary.providerAvailable ? 'Available' : 'Unavailable'} tone="navy" />
        </div>
        </>
      )}

      <div className="admin-orders-toolbar" style={{ marginBottom: '1rem' }}>
        <form className="admin-orders-filters" onSubmit={(event) => { event.preventDefault(); setPage(1) }}>
          <label className="admin-order-search">
            <span className="admin-order-sr-only">Search payments</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search order or customer" />
          </label>
          <label>
            <span className="admin-order-sr-only">Payment method</span>
            <select value={methodFilter} onChange={(event) => { setMethodFilter(event.target.value); setPage(1) }}>
              <option value="">All payment methods</option>
              {PAYMENT_METHODS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label>
            <span className="admin-order-sr-only">Payment status</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1) }}>
              <option value="">All payment statuses</option>
              {PAYMENT_OPTIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setSearch(''); setMethodFilter(''); setStatusFilter(''); setPage(1) }}>Reset</button>
        </form>
      </div>

      {requestStatus === 'ready' && !items.length && (
        <div className="admin-product-feedback is-empty"><span aria-hidden="true">▤</span><strong>No payment records match</strong><p>Try adjusting the filters or check back later.</p></div>
      )}

      {requestStatus === 'ready' && items.length > 0 && (
        <div className="admin-order-table-wrap">
          <table className="admin-order-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Method</th>
                <th>Amount</th>
                <th>Provider</th>
                <th>Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {items.map((order) => (
                <tr key={order.id}>
                  <td>
                    <button type="button" className="admin-dashboard-order-link" onClick={() => onNavigate(`/admin/orders/${encodeURIComponent(order.id)}`)}>{order.orderNumber}</button>
                  </td>
                  <td><strong>{order.customerName}</strong></td>
                  <td>{label(order.paymentMethod)}</td>
                  <td>{currency(order.amount)}</td>
                  <td>{order.providerReference || '—'}</td>
                  <td><span className={badgeClass(order.paymentStatus)}>{label(order.paymentStatus)}</span></td>
                  <td>{new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(order.updatedAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination.pages > 1 && (
        <div className="admin-product-pagination" style={{ marginTop: '1rem' }}>
          <span>{pagination.total} payments</span>
          <div>
            <button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
            <span>Page {page} of {pagination.pages}</span>
            <button type="button" disabled={page >= pagination.pages} onClick={() => setPage((current) => Math.min(pagination.pages, current + 1))}>Next</button>
          </div>
        </div>
      )}
    </section>
  )
}
