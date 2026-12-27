import { useEffect, useState } from 'react'
import { downloadAdminGstReport, getAdminGstReport } from './api/admin.api'
import './AdminGstReports.css'

const EMPTY_FILTERS = { gstRate: '', paymentStatus: '', orderStatus: '' }

function currency(value) {
  if (value === null || value === undefined) return 'Not available'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function display(value) {
  return value === null || value === undefined || value === '' ? 'Not available' : value
}

function date(value) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value))
}

function makeQuery(selection) {
  const params = new URLSearchParams({ range: selection.range })
  if (selection.range === 'custom') {
    params.set('from', selection.from)
    params.set('to', selection.to)
  }
  for (const key of ['gstRate', 'paymentStatus', 'orderStatus']) {
    if (selection[key]) params.set(key, selection[key])
  }
  return params
}

function downloadFile({ blob, filename }) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function Metric({ label, value, note }) {
  return (
    <article className="admin-gst-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  )
}

export default function AdminGstReports() {
  const [range, setRange] = useState('month')
  const [customDates, setCustomDates] = useState({ from: '', to: '' })
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [selection, setSelection] = useState({ range: 'month', ...EMPTY_FILTERS })
  const [report, setReport] = useState(null)
  const [reportSelection, setReportSelection] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [requestFailed, setRequestFailed] = useState(false)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    getAdminGstReport(makeQuery(selection), { signal: controller.signal })
      .then((result) => {
        if (!active) return
        setReport(result)
        setReportSelection(selection)
        setRequestFailed(false)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setReport(null)
        setReportSelection(null)
        setRequestFailed(true)
        setError(requestError.message)
        setStatus('error')
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [selection])

  function applyFilters(event) {
    event.preventDefault()
    if (range === 'custom' && (!customDates.from || !customDates.to)) {
      setReport(null)
      setReportSelection(null)
      setRequestFailed(false)
      setStatus('error')
      setError('Select both dates for the custom reporting period.')
      return
    }
    setReport(null)
    setReportSelection(null)
    setRequestFailed(false)
    setStatus('loading')
    setError('')
    setSelection({ range, ...(range === 'custom' ? customDates : {}), ...filters })
  }

  async function downloadWorkbook() {
    setDownloading(true)
    setError('')
    try {
      downloadFile(await downloadAdminGstReport(makeQuery(reportSelection)))
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setDownloading(false)
    }
  }

  const summary = report?.summary
  return (
    <section className={`admin-gst-report${status === 'loading' ? ' is-refreshing' : ''}`}>
      <form className="admin-gst-toolbar" onSubmit={applyFilters}>
        <label><span>Reporting period</span><select value={range} onChange={(event) => setRange(event.target.value)}>
          <option value="month">This Month</option>
          <option value="lastMonth">Last Month</option>
          <option value="custom">Custom Date Range</option>
        </select></label>
        {range === 'custom' && (
          <div className="admin-gst-date-range">
            <label><span>From</span><input required type="date" value={customDates.from} max={customDates.to || undefined} onChange={(event) => setCustomDates((current) => ({ ...current, from: event.target.value }))} /></label>
            <label><span>To</span><input required type="date" value={customDates.to} min={customDates.from || undefined} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setCustomDates((current) => ({ ...current, to: event.target.value }))} /></label>
          </div>
        )}
        <label><span>GST rate</span><select value={filters.gstRate} onChange={(event) => setFilters((current) => ({ ...current, gstRate: event.target.value }))}>
          <option value="">All rates</option><option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18">18%</option><option value="28">28%</option>
        </select></label>
        <label><span>Payment status</span><select value={filters.paymentStatus} onChange={(event) => setFilters((current) => ({ ...current, paymentStatus: event.target.value }))}>
          <option value="">All payment statuses</option>{['pending', 'processing', 'paid', 'failed', 'cancelled', 'refunded'].map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
        </select></label>
        <label><span>Order status</span><select value={filters.orderStatus} onChange={(event) => setFilters((current) => ({ ...current, orderStatus: event.target.value }))}>
          <option value="">All order statuses</option>{['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
        </select></label>
        <button type="submit" className="admin-product-button admin-product-button-primary">View report</button>
        <button type="button" className="admin-product-button admin-product-button-muted" disabled={!report || !reportSelection || status !== 'ready' || downloading} onClick={downloadWorkbook}>{downloading ? 'Preparing Excel…' : 'Download Excel'}</button>
        {report && <span className="admin-gst-period">{report.period.startDate} – {report.period.endDate} · UTC</span>}
      </form>

      {error && <div className="admin-gst-error" role="alert">{error}</div>}
      {status === 'loading' && <div className="admin-gst-feedback" role="status"><span className="admin-product-spinner" />Loading GST report…</div>}
      {status === 'error' && <div className="admin-gst-feedback" role="alert"><strong>GST report couldn’t load</strong><p>{error}</p>{requestFailed && <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setError(''); setSelection((current) => ({ ...current })) }}>Try again</button>}</div>}

      {summary && (
        <>
          <div className="admin-gst-metrics">
            <Metric label="Total Sales" value={currency(summary.totalSales)} note={`${summary.orderCount} orders in this report`} />
            <Metric label="Taxable Sales" value={currency(summary.taxableSales)} note="Sum of available stored snapshots" />
            <Metric label="Total GST" value={currency(summary.totalGst)} note={`${summary.unavailableTaxItems} item(s) without a usable snapshot`} />
            <Metric label="CGST" value="Not classified" note="Seller state is not configured" />
            <Metric label="SGST" value="Not classified" note="Seller state is not configured" />
            <Metric label="IGST" value="Not classified" note="Seller state is not configured" />
          </div>

          <div className="admin-gst-notice">
            <strong>Internal accounting report · Not an official GST return</strong>
            <p>Taxable values and GST are read from order-time item snapshots. Discounts and shipping are not allocated to items, and cancelled/refunded orders are not adjusted because corresponding refund values are not stored.</p>
          </div>

          <div className="admin-gst-table-wrap">
            <table className="admin-gst-table">
              <thead><tr><th>Invoice / order</th><th>Date</th><th>Customer / GSTIN</th><th>State / place of supply</th><th>Item</th><th>Qty</th><th>Inclusive unit price</th><th>Taxable value</th><th>Rate</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Total GST</th><th>Discount</th><th>Shipping</th><th>Invoice total</th><th>Payment</th><th>Order</th></tr></thead>
              <tbody>{report.rows.map((row, index) => (
                <tr key={`${row.orderId}-${index}`}>
                  <td><strong>{row.invoiceNumber}</strong><small>{row.orderId}</small></td>
                  <td>{date(row.invoiceDate)}</td>
                  <td>{row.customerName}<small>GSTIN: {display(row.customerGstin)}</small></td>
                  <td>{display(row.billingState)}<small>Supply: {display(row.placeOfSupply)}</small></td>
                  <td>{display(row.itemName)}<small>HSN/SAC: {display(row.hsnSac)}</small></td>
                  <td>{display(row.quantity)}</td>
                  <td>{currency(row.inclusiveUnitPrice)}</td>
                  <td>{currency(row.taxableValue)}</td>
                  <td>{row.gstRate === null ? 'Not available' : `${row.gstRate}%`}</td>
                  <td>{currency(row.cgst)}</td><td>{currency(row.sgst)}</td><td>{currency(row.igst)}</td>
                  <td>{currency(row.totalGst)}</td><td>{currency(row.discount)}</td><td>{currency(row.shipping)}</td><td>{currency(row.invoiceTotal)}</td>
                  <td>{row.paymentStatus}</td><td>{row.orderStatus}</td>
                </tr>
              ))}</tbody>
            </table>
            {status === 'ready' && !report.rows.length && <div className="admin-gst-empty">No orders match the selected reporting period and filters.</div>}
          </div>

          <details className="admin-gst-limitations">
            <summary>Data availability and report limitations</summary>
            <ul>{report.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul>
          </details>
        </>
      )}
    </section>
  )
}
