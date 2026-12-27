import { useEffect, useState } from 'react'
import { getAdminShippingPolicies, saveAdminShippingPolicies } from './api/admin.api'
import './AdminShippingPolicies.css'

const EMPTY_RULE = { regionCode: '', standardFee: '', expressFee: '', freeShippingThreshold: '' }
const DEFAULT_RULE = { ...EMPTY_RULE, regionCode: 'IN:*' }

function ruleDraft(rule) {
  return {
    regionCode: rule.regionCode,
    standardFee: rule.standardFee === null ? '' : String(rule.standardFee),
    expressFee: rule.expressFee === null ? '' : String(rule.expressFee),
    freeShippingThreshold: rule.freeShippingThreshold === null ? '' : String(rule.freeShippingThreshold),
  }
}

function policyRule(rule) {
  return {
    regionCode: rule.regionCode.trim().toUpperCase(),
    standardFee: rule.standardFee === '' ? null : Number(rule.standardFee),
    expressFee: rule.expressFee === '' ? null : Number(rule.expressFee),
    freeShippingThreshold: rule.freeShippingThreshold === '' ? null : Number(rule.freeShippingThreshold),
  }
}

export default function AdminShippingPolicies() {
  const [rules, setRules] = useState([])
  const [overrideVendorPolicies, setOverrideVendorPolicies] = useState(false)
  const [version, setVersion] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    getAdminShippingPolicies()
      .then(({ policy, overrideVendorPolicies: override }) => {
        if (!active) return
        setRules(policy?.rules?.length ? policy.rules.map(ruleDraft) : [{ ...DEFAULT_RULE }])
        setOverrideVendorPolicies(override === true)
        setVersion(policy?.version || null)
        setStatus('ready')
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Shipping policies could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [retry])

  function updateRule(index, key, value) {
    setRules((current) => current.map((rule, ruleIndex) => (
      index === ruleIndex ? { ...rule, [key]: value } : rule
    )))
    setNotice('')
  }

  async function save(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    setNotice('')
    try {
      const { policy, overrideVendorPolicies: override } = await saveAdminShippingPolicies({
        rules: rules.map(policyRule),
        overrideVendorPolicies,
      })
      setRules(policy.rules.map(ruleDraft))
      setVersion(policy.version)
      setOverrideVendorPolicies(override)
      setStatus('ready')
      setNotice('A new active shipping policy version was saved. Previous policy versions remain preserved.')
    } catch (requestError) {
      setStatus('ready')
      setError(requestError.message || 'Shipping policy could not be saved.')
    }
  }

  return (
    <article className="admin-settings-card admin-shipping-policy-card">
      <header className="admin-settings-card-heading">
        <div>
          <p className="admin-eyebrow">REGIONAL & VENDOR RATES</p>
          <h2>Shipping policies</h2>
          <p>Use IN:*, a two-letter state/UT code, or PIN: followed by a six-digit PIN. PIN rates take priority over state rates, then the India-wide fallback. An IN:* standard fee or an explicit platform standard fee is required; blank rates are not treated as zero.</p>
        </div>
        <span className="admin-settings-source">{version ? `Version ${version}` : 'Not configured'}</span>
      </header>

      {status === 'loading' && <p role="status">Loading shipping policies…</p>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setRetry((value) => value + 1) }}>Retry</button></div>}
      {notice && <p className="admin-settings-feedback is-success" role="status">{notice}</p>}
      {error && status !== 'error' && <p className="admin-product-feedback is-error" role="alert">{error}</p>}

      {status !== 'loading' && status !== 'error' && (
        <form onSubmit={save}>
          <label className="admin-shipping-override">
            <input type="checkbox" checked={overrideVendorPolicies} onChange={(event) => setOverrideVendorPolicies(event.target.checked)} />
            <span>Override vendor rates and free-shipping thresholds with Admin rules when configured</span>
          </label>
          <div className="admin-shipping-rule-list">
            {rules.map((rule, index) => (
              <fieldset className="admin-shipping-rule" key={`${index}-${rule.regionCode}`}>
                <legend>{rule.regionCode === 'IN:*' ? 'Platform default' : `Regional rule ${index}`}</legend>
                <label><span>Region code</span><input value={rule.regionCode} onChange={(event) => updateRule(index, 'regionCode', event.target.value)} required maxLength={14} disabled={rule.regionCode === 'IN:*'} /></label>
                <label><span>Standard fee (INR)</span><input type="number" min="0" max="99999999.99" step="0.01" value={rule.standardFee} onChange={(event) => updateRule(index, 'standardFee', event.target.value)} /></label>
                <label><span>Express fee (INR)</span><input type="number" min="0" max="99999999.99" step="0.01" value={rule.expressFee} onChange={(event) => updateRule(index, 'expressFee', event.target.value)} /></label>
                <label><span>Free delivery above (INR)</span><input type="number" min="0" max="99999999.99" step="0.01" value={rule.freeShippingThreshold} onChange={(event) => updateRule(index, 'freeShippingThreshold', event.target.value)} /></label>
                {rule.regionCode !== 'IN:*' && <button className="admin-shipping-rule-remove is-danger" type="button" onClick={() => setRules((current) => current.filter((_, ruleIndex) => ruleIndex !== index))}>Remove rule</button>}
              </fieldset>
            ))}
          </div>
          <div className="admin-settings-actions">
            <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setRules((current) => [...current, { ...EMPTY_RULE }])}>Add state / region / PIN rule</button>
            <button type="submit" className="admin-product-button admin-product-button-primary" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : 'Save shipping policy'}</button>
          </div>
        </form>
      )}
    </article>
  )
}
