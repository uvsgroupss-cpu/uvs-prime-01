import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import AdminOrders from './AdminOrders'
import './AdminProducts.css'
import './AdminPanel.css'
import './AdminDesignTokens.css'
import './AdminOrdersQAPreview.css'

const ORDER_ID = 'qa-order-1001'
const DETAIL_PATH = `/admin/orders/${ORDER_ID}`
const DEMO_IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#e2e8f0"/><path d="M18 43 28 31l7 8 5-6 8 10H18Z" fill="#94a3b8"/><circle cx="25" cy="22" r="4" fill="#94a3b8"/></svg>')}`

const INITIAL_ORDER = {
  id: ORDER_ID,
  orderNumber: 'QA-DEMO-1001',
  createdAt: '2026-10-30T09:30:00.000Z',
  status: 'confirmed',
  paymentStatus: 'paid',
  paymentMethod: 'online',
  currency: 'INR',
  deliveryMethod: 'standard',
  subtotal: 1598,
  discount: 100,
  shipping: 50,
  total: 1548,
  couponCode: 'QA-DEMO',
  customer: {
    name: 'QA Sample Customer',
    email: 'customer@example.invalid',
    phone: '+910000000001',
  },
  items: [
    { id: 'qa-item-1', name: 'QA Sample Product', image: DEMO_IMAGE, quantity: 2, unitPrice: 799, lineTotal: 1598 },
  ],
  shippingAddress: {
    fullName: 'QA Sample Customer',
    line1: '100 Demo Street',
    locality: 'Preview District',
    city: 'Sample City',
    state: 'Test State',
    pincode: '000000',
    phone: '+910000000001',
  },
  shipment: {
    status: 'created',
    courier: 'Mock courier',
    id: 'mock_shipment_qa_1001',
    awbCode: 'QA-TRACK-1001',
    createdAt: '2026-10-30T10:00:00.000Z',
    trackingUrl: '',
    error: '',
  },
  cancellationRequest: {
    id: 'qa-cancellation-1',
    reason: 'Local QA cancellation request.',
    status: 'requested',
    decisionNote: '',
  },
  returnRequest: {
    id: 'qa-return-1',
    reason: 'Local QA return request.',
    eligibility: 'review_required',
    status: 'requested',
    decisionNote: '',
    items: [{ orderItemId: 'qa-item-1', quantity: 1, orderItem: { name: 'QA Sample Product' } }],
  },
  refundReviews: [{
    id: 'qa-refund-1',
    source: 'manual',
    requestedAmount: 25,
    verifiedRefundableBalance: 25,
    reason: 'Local QA refund review.',
    status: 'manual_review',
    verificationReference: 'QA-LOCAL-REFERENCE',
    reviewNote: '',
  }],
  hasVerifiedCapturedPayment: true,
}

const DEMO_ORDERS = [
  { ...INITIAL_ORDER, status: 'confirmed' },
  {
    ...INITIAL_ORDER,
    id: 'qa-order-1002',
    orderNumber: 'QA-DEMO-1002',
    status: 'processing',
    paymentStatus: 'pending',
    paymentMethod: 'cod',
    total: 799,
    customer: { ...INITIAL_ORDER.customer, name: 'QA Demo Buyer Two', email: 'buyer2@example.invalid' },
    items: [{ ...INITIAL_ORDER.items[0], id: 'qa-item-2', quantity: 1, lineTotal: 799 }],
  },
  {
    ...INITIAL_ORDER,
    id: 'qa-order-1003',
    orderNumber: 'QA-DEMO-1003',
    status: 'shipped',
    shipment: { ...INITIAL_ORDER.shipment, status: 'in_transit' },
    customer: { ...INITIAL_ORDER.customer, name: 'QA Demo Buyer Three', email: 'buyer3@example.invalid' },
  },
]

const DEMO_LIFECYCLE_QUEUE = {
  cancellations: [{
    id: 'qa-cancellation-1',
    reason: 'Local QA cancellation request.',
    status: 'requested',
    requestedAt: '2026-10-30T11:00:00.000Z',
    order: { id: ORDER_ID, orderNumber: 'QA-DEMO-1001', customer: { name: 'QA Sample Customer' } },
  }],
  returns: [{
    id: 'qa-return-1',
    reason: 'Local QA return request.',
    eligibility: 'review_required',
    status: 'requested',
    requestedAt: '2026-10-29T11:00:00.000Z',
    order: { id: ORDER_ID, orderNumber: 'QA-DEMO-1001', customer: { name: 'QA Sample Customer' } },
  }],
  refunds: [{
    id: 'qa-refund-1',
    amount: 25,
    reason: 'Local QA refund review.',
    status: 'manual_review',
    requestedAt: '2026-10-28T11:00:00.000Z',
    order: { id: ORDER_ID, orderNumber: 'QA-DEMO-1001', customer: { name: 'QA Sample Customer' } },
  }],
}

function responseFor(data, status = 200) {
  const body = status >= 400
    ? { error: { message: data } }
    : { data }
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

export default function AdminOrdersQAPreview() {
  const [scenario, setScenario] = useState('list')
  const [orderPath, setOrderPath] = useState('/admin/orders')
  const [componentRevision, setComponentRevision] = useState(0)
  const [actionState, setActionState] = useState('idle')
  const [requestLog, setRequestLog] = useState([])
  const scenarioRef = useRef('list')
  const orderStatusRef = useRef('confirmed')
  const pendingRequestRef = useRef(null)
  const logIdRef = useRef(0)

  const appendLog = useCallback((method, path, outcome) => {
    const id = ++logIdRef.current
    setRequestLog((current) => [
      ...current.slice(-29),
      { id, method, path, outcome },
    ])
  }, [])

  useLayoutEffect(() => {
    const originalFetch = window.fetch
    const apiBasePath = new URL(
      (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, ''),
      window.location.origin,
    ).pathname.replace(/\/+$/, '')
    let disposed = false

    function mockFetch(input, init = {}) {
      const requestUrl = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      const method = String(init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase()
      const url = new URL(requestUrl, window.location.origin)
      const path = `${url.pathname}${url.search}`
      const route = apiBasePath && (url.pathname === apiBasePath || url.pathname.startsWith(`${apiBasePath}/`))
        ? url.pathname.slice(apiBasePath.length) || '/'
        : url.pathname

      if (disposed) {
        appendLog(method, path, 'rejected: QA adapter is disposed')
        return Promise.reject(new Error('QA adapter is disposed.'))
      }

      if (method === 'GET' && route === '/admin/orders') {
        appendLog(method, path, scenarioRef.current === 'error' ? 'mock error response' : 'mock list response')
        if (scenarioRef.current === 'error') {
          return Promise.resolve(responseFor('QA mock: orders list error state.', 503))
        }
        const items = scenarioRef.current === 'empty' ? [] : clone(DEMO_ORDERS)
        const total = items.length
        return Promise.resolve(responseFor({
          items,
          pagination: { page: 1, limit: 20, total, pages: total ? 1 : 0 },
        }))
      }

      if (method === 'GET' && route === '/admin/orders/lifecycle-requests') {
        appendLog(method, path, 'mock lifecycle queue response')
        return Promise.resolve(responseFor(clone(DEMO_LIFECYCLE_QUEUE)))
      }

      if (method === 'GET' && route === DETAIL_PATH) {
        appendLog(method, path, 'mock order detail response')
        return Promise.resolve(responseFor({ ...clone(INITIAL_ORDER), status: orderStatusRef.current }))
      }

      if (method === 'PATCH' && route === `${DETAIL_PATH}/status`) {
        if (pendingRequestRef.current) {
          appendLog(method, path, 'blocked duplicate mock request')
          return Promise.resolve(responseFor('A Mark Processing mock is already pending.', 409))
        }

        appendLog(method, path, 'pending mock response; no network request')
        setActionState('pending')
        return new Promise((resolve) => {
          let settled = false
          const settle = (outcome, cleanup = false) => {
            if (settled) return
            settled = true
            pendingRequestRef.current = null
            if (outcome === 'success') orderStatusRef.current = 'processing'
            if (!cleanup) {
              const successful = outcome === 'success'
              appendLog(method, path, successful ? 'resolved with mock success' : 'resolved with mock failure')
              setActionState(successful ? 'success' : 'failure')
            }
            resolve(successfulResponse(outcome))
          }
          pendingRequestRef.current = { settle }
        })
      }

      if (method !== 'GET' && route.startsWith('/admin/orders/')) {
        appendLog(method, path, 'blocked local-only mutation')
        return Promise.resolve(responseFor('QA preview blocks lifecycle mutations.', 403))
      }

      appendLog(method, path, 'rejected: unexpected URL or method; no network fallback')
      return Promise.reject(new Error(`QA preview blocked unexpected ${method} request to ${path}.`))
    }

    function successfulResponse(outcome) {
      return outcome === 'success'
        ? responseFor({ ...clone(INITIAL_ORDER), status: 'processing' })
        : responseFor('QA mock: controlled Mark Processing failure.', 503)
    }

    window.fetch = mockFetch

    return () => {
      disposed = true
      pendingRequestRef.current?.settle('failure', true)
      pendingRequestRef.current = null
      scenarioRef.current = 'disposed'
      window.fetch = originalFetch
    }
  }, [appendLog])

  function showScenario(nextScenario) {
    pendingRequestRef.current?.settle('failure')
    pendingRequestRef.current = null
    scenarioRef.current = nextScenario
    orderStatusRef.current = 'confirmed'
    setActionState('idle')
    setScenario(nextScenario)
    setOrderPath(nextScenario === 'detail' ? DETAIL_PATH : '/admin/orders')
    setComponentRevision((current) => current + 1)
  }

  function prepareMarkProcessing() {
    showScenario('detail')
  }

  function handleNavigate(path) {
    if (path === '/admin/orders') {
      showScenario('list')
      return
    }
    if (path === DETAIL_PATH) showScenario('detail')
  }

  function resolvePendingAction() {
    pendingRequestRef.current?.settle('success')
  }

  function rejectPendingAction() {
    pendingRequestRef.current?.settle('failure')
  }

  function probeNetworkGuard() {
    window.fetch('/__admin-orders-qa-unexpected-request__')
      .catch(() => {})
  }

  return (
    <div className="admin-app admin-orders-qa">
      <main className="admin-content">
        <header className="admin-orders-qa-heading">
          <div>
            <p className="admin-eyebrow">DEVELOPMENT ONLY · LOCAL FIXTURES</p>
            <h1>Admin Orders QA Preview</h1>
            <p>Renders the actual AdminOrders component. All component requests are intercepted locally.</p>
          </div>
          <span className="admin-orders-qa-network-state" role="status">
            Local fetch guard installed before Admin Orders data effects
          </span>
        </header>

        <section className="admin-orders-qa-controls" aria-label="Orders QA controls">
          <h2>View scenarios</h2>
          <div className="admin-orders-qa-control-row">
            <button type="button" onClick={() => showScenario('list')}>Orders list</button>
            <button type="button" onClick={() => showScenario('detail')}>Order detail</button>
            <button type="button" onClick={() => showScenario('empty')}>Empty results</button>
            <button type="button" onClick={() => showScenario('error')}>Error state</button>
            <button type="button" onClick={prepareMarkProcessing}>Prepare Mark Processing test</button>
          </div>
          <p>Current view: <strong>{scenario}</strong> · Mark Processing mock: <strong>{actionState}</strong></p>
          <div className="admin-orders-qa-control-row">
            <button type="button" disabled={actionState !== 'pending'} onClick={resolvePendingAction}>Resolve pending as success</button>
            <button type="button" disabled={actionState !== 'pending'} onClick={rejectPendingAction}>Reject pending as failure</button>
            <button type="button" onClick={probeNetworkGuard}>Probe blocked network request</button>
            <button type="button" onClick={() => setRequestLog([])}>Clear QA log</button>
          </div>
          <p>For the pending-state check, open Order detail, activate its actual Mark processing button, then resolve or reject the held local response. No lifecycle action changes fixture data.</p>
        </section>

        <section className="admin-orders-qa-component" aria-label="Actual Admin Orders component">
          <AdminOrders key={`${scenario}-${orderPath}-${componentRevision}`} path={orderPath} onNavigate={handleNavigate} />
        </section>

        <section className="admin-orders-qa-log" aria-labelledby="admin-orders-qa-log-title">
          <div className="admin-orders-qa-log-heading">
            <h2 id="admin-orders-qa-log-title">Mock request log</h2>
            <span>Recent log entries: {requestLog.length}</span>
          </div>
          {requestLog.length
            ? <ol aria-live="polite">{requestLog.map((entry) => (
                <li key={entry.id}><code>{entry.method} {entry.path}</code><span>{entry.outcome}</span></li>
              ))}</ol>
            : <p>No component requests recorded yet.</p>}
        </section>
      </main>
    </div>
  )
}
