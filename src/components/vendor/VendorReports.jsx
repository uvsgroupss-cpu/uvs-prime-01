import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorSalesReport } from '../../api/vendor-reports.api'
import './VendorReports.css'

const PAGE_SIZE = 50
const CURRENCY = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function utcDate(value) {
  return value.toISOString().slice(0, 10)
}

function initialPeriod() {
  const to = new Date()
  const from = new Date(to)
  from.setUTCDate(from.getUTCDate() - 29)
  return { from: utcDate(from), to: utcDate(to) }
}

function csvCell(value) {
  const text = String(value ?? '')
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

function downloadCsv(report) {
  const headers = ['Order number', 'Order date', 'Fulfillment status', 'Units', 'Vendor item total']
  const rows = report.items.map((order) => [
    order.orderNumber,
    order.orderCreatedAt,
    order.fulfillmentStatus,
    order.itemCount,
    order.vendorItemSales.toFixed(2),
  ])
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `vendor-sales-${report.period.from}-to-${report.period.to}-page-${report.pagination.page}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export default function VendorReports() {
  const initial = initialPeriod()
  const [filters, setFilters] = useState(initial)
  const [submittedFilters, setSubmittedFilters] = useState(initial)
  const [page, setPage] = useState(1)
  const [report, setReport] = useState(null)
  const [status, setStatus] = useState(apiConfigured ? 'loading' : 'error')
  const [error, setError] = useState(apiConfigured ? '' : 'The vendor service is not connected right now.')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorSalesReport({ ...submittedFilters, page, limit: PAGE_SIZE }).then((result) => {
      if (!active) return
      if (!result?.summary || !Array.isArray(result.items) || !result.pagination) {
        setError('The vendor report service returned an invalid response.')
        setStatus('error')
        return
      }
      setReport(result)
      setStatus('ready')
    }).catch((requestError) => {
      if (!active) return
      setError(requestError.message || 'Vendor sales report could not be loaded.')
      setStatus('error')
    })
    return () => { active = false }
  }, [page, reload, submittedFilters])

  function applyFilters(event) {
    event.preventDefault()
    setPage(1)
    setStatus('loading')
    setError('')
    setSubmittedFilters(filters)
  }

  function refresh() {
    setStatus('loading')
    setError('')
    setReload((value) => value + 1)
  }

  function changePage(nextPage) {
    setStatus('loading')
    setPage(nextPage)
  }

  if (!apiConfigured) {
    return <main className="vendor-workspace"><p className="vendor-workspace-error" role="alert">{error}</p></main>
  }

  return (
    <main className="vendor-workspace vendor-reports">
      <header className="vendor-workspace-header vendor-product-list-header">
        <div>
          <span className="vendor-workspace-eyebrow">PERFORMANCE</span>
          <h1>Sales reports</h1>
          <p>Review order-time vendor item totals for the selected period. These figures are before marketplace deductions and are not payout balances.</p>
        </div>
        <button type="button" className="vendor-workspace-link" onClick={refresh} disabled={status === 'loading'}>Refresh</button>
      </header>

      <form className="vendor-report-filters" onSubmit={applyFilters}>
        <label>From
          <input type="date" required value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} />
        </label>
        <label>To
          <input type="date" required value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} />
        </label>
        <button type="submit" className="vendor-workspace-button">Apply period</button>
        {report && status === 'ready' && <button type="button" className="vendor-workspace-link" onClick={() => downloadCsv(report)}>Export this page</button>}
      </form>

      {status === 'loading' && <p role="status">Loading vendor report…</p>}
      {status === 'error' && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-workspace-button" onClick={refresh}>Try again</button>
        </div>
      )}
      {status === 'ready' && report && (
        <>
          <section className="vendor-report-metrics" aria-label="Sales report summary">
            <article><span>Vendor orders</span><strong>{report.summary.orderCount}</strong></article>
            <article><span>Units</span><strong>{report.summary.unitCount}</strong></article>
            <article><span>Items sold</span><strong>{report.summary.itemCount}</strong></article>
            <article><span>Vendor item total</span><strong>{CURRENCY.format(report.summary.vendorItemSales)}</strong></article>
          </section>
          {report.items.length === 0
            ? <section className="vendor-product-empty" role="status"><h2>No orders in this period</h2><p>Choose another reporting period to view vendor orders.</p></section>
            : <div className="vendor-inventory-table-wrap">
              <table className="vendor-report-table">
                <thead><tr><th scope="col">Order</th><th scope="col">Date</th><th scope="col">Fulfillment</th><th scope="col">Units</th><th scope="col">Vendor item total</th></tr></thead>
                <tbody>{report.items.map((order) => (
                  <tr key={order.id}>
                    <td>{order.orderNumber}</td>
                    <td>{DATE_FORMATTER.format(new Date(order.orderCreatedAt))}</td>
                    <td>{order.fulfillmentStatus}</td>
                    <td>{order.itemCount}</td>
                    <td>{CURRENCY.format(order.vendorItemSales)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>}
          {report.pagination.pages > 1 && (
            <nav className="vendor-product-pagination" aria-label="Sales report pages">
              <span>{report.pagination.total} orders</span>
              <div>
                <button type="button" className="vendor-workspace-link" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
                <span>Page {report.pagination.page} of {report.pagination.pages}</span>
                <button type="button" className="vendor-workspace-link" disabled={page >= report.pagination.pages} onClick={() => changePage(page + 1)}>Next</button>
              </div>
            </nav>
          )}
        </>
      )}
    </main>
  )
}
