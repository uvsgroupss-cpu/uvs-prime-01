import { useEffect, useState } from 'react'
import { getVendorShippingSettings, updateVendorShippingSettings } from '../../api/vendor-shipping.api'
import './VendorShipping.css'

const EMPTY_RULE = { regionCode: '', standardFee: '', expressFee: '', freeShippingThreshold: '' }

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

export default function VendorShipping() {
  const [rules, setRules] = useState([])
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    getVendorShippingSettings()
      .then(({ policy }) => {
        if (!active) return
        setRules(policy?.rules?.length ? policy.rules.map(ruleDraft) : [{ ...EMPTY_RULE, regionCode: 'IN:*' }])
        setStatus('ready')
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Shipping settings could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [retry])

  function updateRule(index, key, value) {
    setRules((current) => current.map((rule, ruleIndex) => (
      ruleIndex === index ? { ...rule, [key]: value } : rule
    )))
    setNotice('')
  }

  async function save(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    setNotice('')
    try {
      await updateVendorShippingSettings({ rules: rules.map(policyRule) })
      setNotice('Your shipping policy was saved. It affects only your products.')
      setStatus('ready')
      setRetry((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message || 'Shipping settings could not be saved.')
      setStatus('ready')
    }
  }

  return (
    <main className="vendor-workspace vendor-shipping">
      <header className="vendor-workspace-header">
        <span className="vendor-workspace-eyebrow">VENDOR SHIPPING</span>
        <h1>Your delivery rates</h1>
        <p>These settings apply only to your products. Platform rules and Admin overrides still apply.</p>
      </header>

      {status === 'loading' && <p role="status">Loading your shipping policy…</p>}
      {status === 'error' && <div className="vendor-workspace-error" role="alert"><p>{error}</p><button className="vendor-workspace-button" type="button" onClick={() => { setStatus('loading'); setRetry((value) => value + 1) }}>Retry</button></div>}
      {notice && <p className="vendor-shipping-notice" role="status">{notice}</p>}
      {error && status !== 'error' && <p className="vendor-workspace-error" role="alert">{error}</p>}

      {status !== 'loading' && status !== 'error' && (
        <form className="vendor-shipping-form" onSubmit={save}>
          <p className="vendor-shipping-note">Use <code>IN:*</code> for your required default rate, a two-letter state/UT code (for example <code>TN</code>), or <code>PIN:600001</code> for a PIN-specific rate. Leave free-shipping minimum blank to inherit the active platform default.</p>
          {rules.map((rule, index) => (
            <fieldset className="vendor-shipping-rule" key={`${index}-${rule.regionCode}`}>
              <legend>{rule.regionCode === 'IN:*' ? 'Default shipping rates' : `Regional rule ${index}`}</legend>
              <label>
                <span>Region code</span>
                <input value={rule.regionCode} onChange={(event) => updateRule(index, 'regionCode', event.target.value)} required maxLength={14} disabled={rule.regionCode === 'IN:*'} />
              </label>
              <label>
                <span>Standard fee (INR)</span>
                <input type="number" min="0" max="99999999.99" step="0.01" value={rule.standardFee} onChange={(event) => updateRule(index, 'standardFee', event.target.value)} required={rule.regionCode === 'IN:*'} />
              </label>
              <label>
                <span>Express fee (INR)</span>
                <input type="number" min="0" max="99999999.99" step="0.01" value={rule.expressFee} onChange={(event) => updateRule(index, 'expressFee', event.target.value)} required={rule.regionCode === 'IN:*'} />
              </label>
              <label>
                <span>Free delivery above (INR)</span>
                <input type="number" min="0" max="99999999.99" step="0.01" value={rule.freeShippingThreshold} onChange={(event) => updateRule(index, 'freeShippingThreshold', event.target.value)} />
              </label>
              {rule.regionCode !== 'IN:*' && <button className="vendor-shipping-remove" type="button" onClick={() => setRules((current) => current.filter((_, ruleIndex) => ruleIndex !== index))}>Remove rule</button>}
            </fieldset>
          ))}
          <div className="vendor-shipping-actions">
            <button type="button" className="vendor-workspace-button" onClick={() => setRules((current) => [...current, { ...EMPTY_RULE }])}>Add regional or PIN rule</button>
            <button type="submit" className="vendor-workspace-button vendor-shipping-save" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : 'Save shipping settings'}</button>
          </div>
        </form>
      )}
    </main>
  )
}
