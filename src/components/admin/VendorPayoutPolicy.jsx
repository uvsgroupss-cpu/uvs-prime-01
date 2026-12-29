import { useEffect, useState } from 'react'
import {
  createMarketplacePayoutPolicy,
  getMarketplacePayoutPolicy,
} from '../../api/finance.api'
import './VendorPayoutPolicy.css'

const MAX_WAITING_PERIOD_DAYS = Math.floor(2147483647 / 24)
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function defaultEffectiveAt() {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000)
  date.setMinutes(0, 0, 0)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? DATE_FORMATTER.format(date) : 'Not available'
}

export default function VendorPayoutPolicy() {
  const [policyList, setPolicyList] = useState({ current: null, items: [] })
  const [waitingPeriodDays, setWaitingPeriodDays] = useState('4')
  const [effectiveAt, setEffectiveAt] = useState(defaultEffectiveAt)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    getMarketplacePayoutPolicy().then((result) => {
      if (!active) return
      if (!Array.isArray(result?.items)) {
        setError('The payout policy service returned an invalid response.')
        setStatus('error')
        return
      }
      setPolicyList(result)
      setStatus('ready')
    }).catch((requestError) => {
      if (!active) return
      setError(requestError.message || 'Payout policy history could not be loaded.')
      setStatus('error')
    })
    return () => { active = false }
  }, [reload])

  async function submit(event) {
    event.preventDefault()
    const days = Number(waitingPeriodDays)
    if (!Number.isSafeInteger(days) || days < 0 || days > MAX_WAITING_PERIOD_DAYS) {
      setError(`Enter a whole number between 0 and ${MAX_WAITING_PERIOD_DAYS}.`)
      return
    }
    const effectiveDate = new Date(effectiveAt)
    if (Number.isNaN(effectiveDate.getTime()) || effectiveDate <= new Date()) {
      setError('Choose a future effective date and time.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    try {
      await createMarketplacePayoutPolicy({
        waitingPeriodDays: days,
        effectiveAt: effectiveDate.toISOString(),
      })
      setNotice('The payout waiting-period change was recorded and will apply on its effective date.')
      setWaitingPeriodDays(String(days))
      setEffectiveAt(defaultEffectiveAt())
      setReload((value) => value + 1)
    } catch (requestError) {
      setError(requestError.message || 'The payout policy could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="vendor-payout-policy">
      <header className="vendor-payout-policy-header">
        <div>
          <span className="vendor-payout-policy-eyebrow">MARKETPLACE GOVERNANCE</span>
          <h1>Payout eligibility policy</h1>
          <p>Changes are append-only, effective-dated, and do not rewrite previously earned or settled order amounts.</p>
        </div>
        <button type="button" disabled={status === 'loading'} onClick={() => { setStatus('loading'); setError(''); setReload((value) => value + 1) }}>Refresh history</button>
      </header>

      <p className="vendor-payout-policy-note" role="note">
        Eligibility begins after the configured waiting period from verified delivery. Policy changes require the dedicated marketplace policy permission.
      </p>
      {notice && <p className="vendor-payout-policy-notice" role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Loading payout policy history…</p>}
      {status === 'error' && (
        <div className="vendor-payout-policy-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => { setStatus('loading'); setError(''); setReload((value) => value + 1) }}>Try again</button>
        </div>
      )}
      {status === 'ready' && (
        <>
          {error && <p className="vendor-payout-policy-error" role="alert">{error}</p>}
          <section className="vendor-payout-policy-card" aria-labelledby="payout-policy-current-title">
            <h2 id="payout-policy-current-title">Current policy</h2>
            {policyList.current
              ? <p><strong>{policyList.current.waitingPeriodHours / 24} days</strong> · Version {policyList.current.version} · Effective {formatDate(policyList.current.effectiveAt)}</p>
              : <p>No effective payout policy is available. Contact marketplace operations before creating a future version.</p>}
          </section>

          <section className="vendor-payout-policy-card" aria-labelledby="payout-policy-schedule-title">
            <h2 id="payout-policy-schedule-title">Schedule a policy change</h2>
            <form className="vendor-payout-policy-form" onSubmit={submit}>
              <label>Waiting period after verified delivery (days)
                <input
                  type="number"
                  min="0"
                  max={MAX_WAITING_PERIOD_DAYS}
                  step="1"
                  required
                  value={waitingPeriodDays}
                  disabled={saving}
                  onChange={(event) => setWaitingPeriodDays(event.target.value)}
                />
              </label>
              <label>Effective date and time
                <input
                  type="datetime-local"
                  required
                  value={effectiveAt}
                  disabled={saving}
                  onChange={(event) => setEffectiveAt(event.target.value)}
                />
              </label>
              <button type="submit" disabled={saving || status !== 'ready'}>
                {saving ? 'Scheduling…' : 'Schedule change'}
              </button>
            </form>
          </section>

          <section className="vendor-payout-policy-card" aria-labelledby="payout-policy-history-title">
            <h2 id="payout-policy-history-title">Policy history</h2>
            {policyList.items.length === 0
              ? <p>No policy versions are recorded.</p>
              : <div className="vendor-payout-policy-table-wrap">
                <table className="vendor-payout-policy-table">
                  <thead><tr><th scope="col">Version</th><th scope="col">Waiting period</th><th scope="col">Effective</th><th scope="col">Recorded</th><th scope="col">Created by</th></tr></thead>
                  <tbody>{policyList.items.map((policy) => (
                    <tr key={policy.id}>
                      <td>{policy.version}</td>
                      <td>{policy.waitingPeriodHours / 24} days</td>
                      <td>{formatDate(policy.effectiveAt)}</td>
                      <td>{formatDate(policy.createdAt)}</td>
                      <td>{policy.createdByUserId || 'System'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>}
          </section>
        </>
      )}
    </section>
  )
}
