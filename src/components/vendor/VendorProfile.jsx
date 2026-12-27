import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorProfile, updateVendorProfile } from '../../api/vendor-profile.api'
import './VendorProfile.css'

export default function VendorProfile() {
  const [profile, setProfile] = useState(null)
  const [displayName, setDisplayName] = useState('')
  const [status, setStatus] = useState(apiConfigured ? 'loading' : 'error')
  const [error, setError] = useState(apiConfigured ? '' : 'The vendor service is not connected right now.')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorProfile().then((result) => {
      if (!active) return
      if (!result || typeof result.displayName !== 'string') {
        setError('The vendor profile service returned an invalid response.')
        setStatus('error')
        return
      }
      setProfile(result)
      setDisplayName(result.displayName)
      setStatus('ready')
    }).catch((requestError) => {
      if (!active) return
      setError(requestError.message || 'Vendor profile could not be loaded.')
      setStatus('error')
    })
    return () => { active = false }
  }, [reload])

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const updated = await updateVendorProfile({ displayName: displayName.trim() })
      setProfile(updated)
      setDisplayName(updated.displayName)
      setNotice('Your store identity has been updated.')
    } catch (requestError) {
      setError(requestError.message || 'Your vendor profile could not be updated.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="vendor-workspace vendor-profile">
      <header className="vendor-workspace-header">
        <span className="vendor-workspace-eyebrow">STORE IDENTITY</span>
        <h1>Store profile</h1>
        <p>Update your marketplace display name. Changes are recorded in the marketplace audit history.</p>
      </header>
      {status === 'loading' && <p role="status">Loading vendor profile…</p>}
      {status === 'error' && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          {apiConfigured && <button type="button" className="vendor-workspace-button" onClick={() => { setError(''); setStatus('loading'); setReload((value) => value + 1) }}>Try again</button>}
        </div>
      )}
      {notice && <p className="vendor-workspace-notice" role="status">{notice}</p>}
      {status === 'ready' && profile && (
        <section className="vendor-profile-card">
          <form onSubmit={submit}>
            <label htmlFor="vendor-profile-name">Store display name</label>
            <input
              id="vendor-profile-name"
              name="displayName"
              minLength="2"
              maxLength="120"
              required
              value={displayName}
              disabled={saving}
              onChange={(event) => setDisplayName(event.target.value)}
            />
            <label>Store URL slug</label>
            <input value={profile.publicSlug || 'Not configured'} readOnly aria-readonly="true" />
            <p>Changing your display name does not change your public URL or historical order snapshots.</p>
            {error && <p className="vendor-workspace-error" role="alert">{error}</p>}
            <button type="submit" className="vendor-workspace-button" disabled={saving}>
              {saving ? 'Saving…' : 'Save store name'}
            </button>
          </form>
        </section>
      )}
    </main>
  )
}
