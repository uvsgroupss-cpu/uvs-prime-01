import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorEarnings } from '../../api/finance.api'
import './VendorFinance.css'

const CURRENCY = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? DATE.format(date) : 'Not available'
}

export default function VendorFinance() {
  const [earnings, setEarnings] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorEarnings()
      .then((result) => {
        if (!active) return
        if (!result || !Array.isArray(result.payoutHistory)) {
          setError('The finance service returned an invalid response.')
          setStatus('error')
          return
        }
        setEarnings(result)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Vendor earnings could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [retry])

  function reload() {
    setError('')
    setStatus('loading')
    setRetry((value) => value + 1)
  }

  if (!apiConfigured) {
    return <main className="vendor-finance-page"><p className="vendor-finance-error" role="alert">The finance service is not connected right now.</p></main>
  }

  return (
    <main className="vendor-finance-page">
      <header className="vendor-finance-header">
        <div>
          <span className="vendor-finance-eyebrow">VENDOR FINANCE</span>
          <h1>Earnings and payouts</h1>
          <p>Review your pending vendor balance and recorded payout history.</p>
        </div>
        <button type="button" className="vendor-finance-button" disabled={status === 'loading'} onClick={reload}>Refresh</button>
      </header>

      {status === 'loading' && <p role="status">Loading your finance ledger…</p>}
      {status === 'error' && (
        <div className="vendor-finance-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-finance-button" onClick={reload}>Try again</button>
        </div>
      )}
      {status === 'ready' && (
        <>
          <section className="vendor-finance-summary" aria-label="Earnings summary">
            <article><span>Pending balance</span><strong>{CURRENCY.format(earnings.pendingBalance)}</strong></article>
            <article><span>Available for payout</span><strong>{CURRENCY.format(earnings.availableBalance)}</strong></article>
            <article><span>Total paid</span><strong>{CURRENCY.format(earnings.paidBalance)}</strong></article>
          </section>

          <section className="vendor-finance-history" aria-labelledby="vendor-finance-history-title">
            <div className="vendor-finance-section-heading">
              <div>
                <span className="vendor-finance-eyebrow">SETTLEMENT RECORDS</span>
                <h2 id="vendor-finance-history-title">Payout history</h2>
              </div>
            </div>
            {earnings.payoutHistory.length === 0
              ? <p className="vendor-finance-empty" role="status">No payouts have been recorded yet.</p>
              : (
                <div className="vendor-finance-table-wrap">
                  <table className="vendor-finance-table">
                    <thead>
                      <tr><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Reference</th><th scope="col">Orders</th><th scope="col">Status</th></tr>
                    </thead>
                    <tbody>
                      {earnings.payoutHistory.map((payout) => (
                        <tr key={payout.id}>
                          <td>{formatDate(payout.paidAt || payout.createdAt)}</td>
                          <td>{CURRENCY.format(payout.amount)}</td>
                          <td>{payout.referenceNumber || 'Not provided'}</td>
                          <td>{payout.orderCount}</td>
                          <td><span className={`vendor-finance-status vendor-finance-status-${payout.status.toLowerCase()}`}>{payout.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </section>
        </>
      )}
    </main>
  )
}
