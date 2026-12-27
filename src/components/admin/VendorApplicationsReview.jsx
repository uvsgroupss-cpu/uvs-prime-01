import { useEffect, useState } from 'react'
import { decideVendorApplication, getVendorApplications } from '../../api/vendor-applications.api'
import './VendorApplicationsReview.css'

const PAGE_SIZE = 20

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : 'Not available'
}

function ApplicationRow({ application, onDecided }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const data = application.applicationData || {}
  const contact = data.contactDetails || {}

  async function decide(decision) {
    const normalizedReason = reason.trim()
    if (!normalizedReason) {
      setError('Enter a review reason before making a decision.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await decideVendorApplication(application.id, decision, normalizedReason)
      onDecided()
    } catch (requestError) {
      setError(requestError.message || 'The application decision could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr>
      <td>
        <strong>{data.storeName || 'Unnamed store'}</strong>
        <span className="vendor-review-secondary">Application {application.id}</span>
      </td>
      <td>
        <strong>{data.gstin || 'Not provided'}</strong>
        <span className="vendor-review-secondary">{contact.name || 'No contact name'}</span>
        <span className="vendor-review-secondary">{contact.email || 'No email'}</span>
        <span className="vendor-review-secondary">{contact.phone || 'No phone'}</span>
      </td>
      <td>{formatDate(application.submittedAt || application.createdAt)}</td>
      <td>{application.applicantUserId || 'Not available'}</td>
      <td>
        <label className="vendor-review-visually-hidden" htmlFor={`vendor-review-reason-${application.id}`}>
          Review reason for {data.storeName || 'vendor application'}
        </label>
        <textarea
          id={`vendor-review-reason-${application.id}`}
          rows="3"
          maxLength="1000"
          required
          value={reason}
          disabled={busy}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Reason required"
        />
        {error && <span className="vendor-review-row-error" role="alert">{error}</span>}
      </td>
      <td>
        <div className="vendor-review-actions">
          <button type="button" className="vendor-review-approve" disabled={busy} onClick={() => decide('APPROVED')}>
            {busy ? 'Saving…' : 'Approve'}
          </button>
          <button type="button" className="vendor-review-reject" disabled={busy} onClick={() => decide('REJECTED')}>
            {busy ? 'Saving…' : 'Reject'}
          </button>
          <button type="button" className="vendor-review-correction" disabled={busy} onClick={() => decide('NEEDS_INFO')}>
            {busy ? 'Saving…' : 'Request changes'}
          </button>
        </div>
      </td>
    </tr>
  )
}

export default function VendorApplicationsReview() {
  const [applications, setApplications] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [page, setPage] = useState(1)
  const [reload, setReload] = useState(0)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    getVendorApplications({ status: 'PENDING', page, limit: PAGE_SIZE })
      .then((result) => {
        if (!active) return
        if (!Array.isArray(result?.items) || !result.pagination) {
          setError('The application service returned an invalid response.')
          setStatus('error')
          return
        }
        setApplications(result.items)
        setPagination(result.pagination)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Vendor applications could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [page, reload])

  function reloadApplications() {
    setStatus('loading')
    setError('')
    setReload((current) => current + 1)
  }

  function changePage(nextPage) {
    setStatus('loading')
    setError('')
    setPage(nextPage)
  }

  function handleDecisionSaved() {
    setNotice('The application decision was saved.')
    setStatus('loading')
    setError('')
    setReload((current) => current + 1)
  }

  return (
    <section className="vendor-review-page">
      <header className="vendor-review-header">
        <div>
          <span className="vendor-review-eyebrow">MARKETPLACE GOVERNANCE</span>
          <h1>Vendor applications</h1>
          <p>Review pending applications, approve or reject them, or request corrections with a reason.</p>
        </div>
        <button type="button" className="vendor-review-refresh" disabled={status === 'loading'} onClick={reloadApplications}>
          Refresh
        </button>
      </header>

      {notice && <p className="vendor-review-notice" role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Loading pending vendor applications…</p>}
      {status === 'error' && (
        <div className="vendor-review-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={reloadApplications}>Try again</button>
        </div>
      )}
      {status === 'ready' && applications.length === 0 && (
        <p className="vendor-review-empty" role="status">There are no pending vendor applications on this page.</p>
      )}
      {status === 'ready' && applications.length > 0 && (
        <>
          <div className="vendor-review-table-wrap">
            <table className="vendor-review-table">
              <thead>
                <tr>
                  <th scope="col">Store</th>
                  <th scope="col">GSTIN and contact</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Applicant ID</th>
                  <th scope="col">Review reason</th>
                  <th scope="col">Decision</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((application) => (
                  <ApplicationRow key={application.id} application={application} onDecided={handleDecisionSaved} />
                ))}
              </tbody>
            </table>
          </div>
          <nav className="vendor-review-pagination" aria-label="Vendor application pages">
            <span>{pagination.total} pending {pagination.total === 1 ? 'application' : 'applications'}</span>
            <div>
              <button type="button" disabled={page <= 1 || status === 'loading'} onClick={() => changePage(Math.max(1, page - 1))}>Previous</button>
              <span>Page {pagination.page || page} of {Math.max(1, pagination.pages || 1)}</span>
              <button type="button" disabled={page >= pagination.pages || status === 'loading'} onClick={() => changePage(page + 1)}>Next</button>
            </div>
          </nav>
        </>
      )}
    </section>
  )
}
