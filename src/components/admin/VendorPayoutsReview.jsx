import { useEffect, useState } from 'react'
import {
  approveMarketplacePayout,
  getMarketplacePayoutBatches,
  getMarketplacePayouts,
  prepareMarketplacePayout,
  reconcileMarketplacePayout,
  recordMarketplacePayout,
} from '../../api/finance.api'
import './VendorPayoutsReview.css'

const PAGE_SIZE = 20
const CURRENCY = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })

export default function VendorPayoutsReview() {
  const [vendors, setVendors] = useState([])
  const [batches, setBatches] = useState([])
  const [permissions, setPermissions] = useState({ canPrepare: false, canReconcile: false })
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [batchPagination, setBatchPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [page, setPage] = useState(1)
  const [batchPage, setBatchPage] = useState(1)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [references, setReferences] = useState({})
  const [reconciliationInputs, setReconciliationInputs] = useState({})
  const [busyAction, setBusyAction] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([
      getMarketplacePayouts({ page, limit: PAGE_SIZE }),
      getMarketplacePayoutBatches({ page: batchPage, limit: PAGE_SIZE }),
    ])
      .then(([balanceResult, batchResult]) => {
        if (!active) return
        if (!Array.isArray(balanceResult?.items) || !balanceResult.pagination
          || !Array.isArray(batchResult?.items) || !batchResult.pagination) {
          setError('The finance service returned an invalid response.')
          setStatus('error')
          return
        }
        setVendors(balanceResult.items)
        setPermissions(balanceResult.permissions || { canPrepare: false, canReconcile: false })
        setBatches(batchResult.items)
        setPagination(balanceResult.pagination)
        setBatchPagination(batchResult.pagination)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Vendor payout balances could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [page, batchPage, reload])

  function refresh() {
    setError('')
    setNotice('')
    setStatus('loading')
    setReload((value) => value + 1)
  }

  async function performAction(actionKey, operation, successMessage) {
    setBusyAction(actionKey)
    setError('')
    setNotice('')
    try {
      await operation()
      setNotice(successMessage)
      setReload((value) => value + 1)
    } catch (requestError) {
      setError(requestError.message || 'The payout action could not be completed.')
      if (actionKey.startsWith('reconcile:')) {
        setStatus('loading')
        setReload((value) => value + 1)
      }
    } finally {
      setBusyAction('')
    }
  }

  return (
    <section className="vendor-payout-page">
      <header className="vendor-payout-header">
        <div>
          <span className="vendor-payout-eyebrow">MARKETPLACE FINANCE</span>
          <h1>Vendor payouts</h1>
          <p>Prepare payouts, independently reconcile their order snapshots, approve, and manually record transfers.</p>
        </div>
        <button type="button" disabled={status === 'loading'} onClick={refresh}>Refresh</button>
      </header>

      <p className="vendor-payout-warning" role="note">
        No payment is initiated here. Reconciliation records manual evidence against eligible order snapshots; it is not bank reconciliation.
      </p>
      {notice && <p className="vendor-payout-notice" role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Loading payable vendor balances…</p>}
      {status === 'error' && (
        <div className="vendor-payout-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={refresh}>Try again</button>
        </div>
      )}
      {status === 'ready' && vendors.length === 0 && batches.length === 0 && (
        <p className="vendor-payout-empty" role="status">No delivered vendor balances are pending.</p>
      )}
      {status === 'ready' && vendors.length > 0 && (
        <>
          <div className="vendor-payout-table-wrap">
            <table className="vendor-payout-table">
              <thead>
                <tr><th scope="col">Vendor</th><th scope="col">Pending</th><th scope="col">Available now</th><th scope="col">Action</th></tr>
              </thead>
              <tbody>
                {vendors.map((vendor) => (
                  <tr key={vendor.vendorId}>
                    <td><strong>{vendor.displayName}</strong></td>
                    <td>{CURRENCY.format(vendor.pendingBalance)}</td>
                    <td>
                      <strong>{CURRENCY.format(vendor.availableBalance)}</strong>
                      <span className="vendor-payout-secondary">{vendor.availableOrderCount} eligible orders</span>
                    </td>
                    <td>
                      {permissions.canPrepare && (
                        <button
                          type="button"
                          disabled={busyAction !== '' || vendor.availableBalance <= 0}
                          onClick={() => performAction(
                            `prepare:${vendor.vendorId}`,
                            () => prepareMarketplacePayout(vendor.vendorId),
                            'Payout prepared and sent for independent review.',
                          )}
                        >
                          {busyAction === `prepare:${vendor.vendorId}` ? 'Preparing…' : 'Prepare payout'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="vendor-payout-pagination" aria-label="Vendor payout pages">
            <span>{pagination.total} vendors with pending balances</span>
            <div>
              <button type="button" disabled={page <= 1 || status === 'loading'} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
              <span>Page {pagination.page || page} of {Math.max(1, pagination.pages || 1)}</span>
              <button type="button" disabled={page >= pagination.pages || status === 'loading'} onClick={() => setPage((value) => value + 1)}>Next</button>
            </div>
          </nav>
        </>
      )}
      {status === 'ready' && batches.length > 0 && (
        <section className="vendor-payout-batches" aria-labelledby="vendor-payout-batches-title">
          <h2 id="vendor-payout-batches-title">Payout batches</h2>
          <div className="vendor-payout-table-wrap">
            <table className="vendor-payout-table">
              <thead>
                <tr>
                  <th scope="col">Vendor</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Orders</th>
                  <th scope="col">Manual reconciliation</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => (
                  <tr key={batch.id}>
                    <td>{batch.vendorName || batch.vendorId}</td>
                    <td>{CURRENCY.format(batch.amount)}</td>
                    <td>{batch.status}</td>
                    <td>{batch.orderCount}</td>
                    <td>
                      {batch.reconciliation
                        ? <><strong>{batch.reconciliation.outcome}</strong><span className="vendor-payout-secondary">{batch.reconciliation.referenceNumber}</span></>
                        : 'Pending'}
                    </td>
                    <td>{batch.referenceNumber || '—'}</td>
                    <td>
                      {batch.actions?.canReconcile && batch.reconciliation?.outcome !== 'MATCHED' && (
                        <form
                          className="vendor-payout-reconciliation-form"
                          onSubmit={(event) => {
                            event.preventDefault()
                            const values = reconciliationInputs[batch.id] || {}
                            performAction(
                              `reconcile:${batch.id}`,
                              () => reconcileMarketplacePayout(batch.id, {
                                referenceNumber: values.referenceNumber || '',
                                observedAmount: values.observedAmount || '',
                                observedOrderCount: Number(values.observedOrderCount),
                              }),
                              'Manual reconciliation matched the payout snapshots.',
                            )
                          }}
                        >
                          <label className="vendor-payout-visually-hidden" htmlFor={`reconciliation-reference-${batch.id}`}>
                            Manual reconciliation reference for {batch.vendorName || batch.vendorId}
                          </label>
                          <input
                            id={`reconciliation-reference-${batch.id}`}
                            required
                            maxLength={191}
                            value={reconciliationInputs[batch.id]?.referenceNumber || ''}
                            onChange={(event) => setReconciliationInputs((current) => ({
                              ...current,
                              [batch.id]: { ...current[batch.id], referenceNumber: event.target.value },
                            }))}
                            placeholder="Reconciliation reference"
                          />
                          <label className="vendor-payout-visually-hidden" htmlFor={`reconciliation-amount-${batch.id}`}>
                            Independently observed amount for {batch.vendorName || batch.vendorId}
                          </label>
                          <input
                            id={`reconciliation-amount-${batch.id}`}
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            required
                            value={reconciliationInputs[batch.id]?.observedAmount || ''}
                            onChange={(event) => setReconciliationInputs((current) => ({
                              ...current,
                              [batch.id]: { ...current[batch.id], observedAmount: event.target.value },
                            }))}
                            placeholder="Observed amount"
                          />
                          <label className="vendor-payout-visually-hidden" htmlFor={`reconciliation-orders-${batch.id}`}>
                            Independently observed order count for {batch.vendorName || batch.vendorId}
                          </label>
                          <input
                            id={`reconciliation-orders-${batch.id}`}
                            type="number"
                            inputMode="numeric"
                            min="0"
                            step="1"
                            required
                            value={reconciliationInputs[batch.id]?.observedOrderCount || ''}
                            onChange={(event) => setReconciliationInputs((current) => ({
                              ...current,
                              [batch.id]: { ...current[batch.id], observedOrderCount: event.target.value },
                            }))}
                            placeholder="Order count"
                          />
                          <button type="submit" disabled={busyAction !== ''}>
                            {busyAction === `reconcile:${batch.id}` ? 'Reconciling…' : 'Reconcile'}
                          </button>
                        </form>
                      )}
                      {batch.actions?.canApprove && (
                        <button
                          type="button"
                          disabled={busyAction !== ''}
                          onClick={() => performAction(
                            `approve:${batch.id}`,
                            () => approveMarketplacePayout(batch.id),
                            'Payout approved. The preparing executor may now transfer it manually.',
                          )}
                        >
                          {busyAction === `approve:${batch.id}` ? 'Approving…' : 'Approve'}
                        </button>
                      )}
                      {batch.actions?.canRecord && (
                        <form
                          className="vendor-payout-form"
                          onSubmit={(event) => {
                            event.preventDefault()
                            performAction(
                              `record:${batch.id}`,
                              () => recordMarketplacePayout(batch.id, references[batch.id] || ''),
                              'Manual transfer recorded.',
                            )
                          }}
                        >
                          <label className="vendor-payout-visually-hidden" htmlFor={`reference-${batch.id}`}>
                            Bank or UPI transfer reference for {batch.vendorName || batch.vendorId}
                          </label>
                          <input
                            id={`reference-${batch.id}`}
                            required
                            maxLength={191}
                            value={references[batch.id] || ''}
                            onChange={(event) => setReferences((current) => ({
                              ...current,
                              [batch.id]: event.target.value,
                            }))}
                            placeholder="Transfer reference"
                          />
                          <button type="submit" disabled={busyAction !== ''}>
                            {busyAction === `record:${batch.id}` ? 'Recording…' : 'Record paid'}
                          </button>
                        </form>
                      )}
                      {!batch.actions?.canApprove && !batch.actions?.canRecord
                        && !(batch.actions?.canReconcile && batch.reconciliation?.outcome !== 'MATCHED') && (
                        <span className="vendor-payout-secondary">No action available</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="vendor-payout-pagination" aria-label="Payout batch pages">
            <span>{batchPagination.total} payout batches</span>
            <div>
              <button type="button" disabled={batchPage <= 1 || status === 'loading'} onClick={() => setBatchPage((value) => Math.max(1, value - 1))}>Previous</button>
              <span>Page {batchPagination.page || batchPage} of {Math.max(1, batchPagination.pages || 1)}</span>
              <button type="button" disabled={batchPage >= batchPagination.pages || status === 'loading'} onClick={() => setBatchPage((value) => value + 1)}>Next</button>
            </div>
          </nav>
        </section>
      )}
    </section>
  )
}
