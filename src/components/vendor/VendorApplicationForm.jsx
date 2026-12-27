import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import {
  getMyVendorApplication,
  resubmitVendorApplication,
  submitVendorApplication,
} from '../../api/vendor-applications.api'
import './VendorApplicationForm.css'

const EMPTY_FORM = {
  storeName: '',
  gstin: '',
  contactDetails: {
    name: '',
    email: '',
    phone: '',
  },
}

export default function VendorApplicationForm() {
  const [form, setForm] = useState(EMPTY_FORM)
  const [application, setApplication] = useState(null)
  const [loading, setLoading] = useState(apiConfigured)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [showForm, setShowForm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getMyVendorApplication()
      .then((result) => {
        if (!active) return
        if (result !== null && (typeof result !== 'object' || typeof result.status !== 'string')) {
          setLoadError('The application service returned an invalid status response.')
          return
        }
        setApplication(result)
        if (result?.status === 'NEEDS_INFO') {
          const applicationData = result.applicationData
          if (!applicationData || typeof applicationData !== 'object') {
            setLoadError('The application needs corrections, but its saved details could not be loaded.')
            return
          }
          setForm({
            storeName: applicationData.storeName || '',
            gstin: applicationData.gstin || '',
            contactDetails: {
              name: applicationData.contactDetails?.name || '',
              email: applicationData.contactDetails?.email || '',
              phone: applicationData.contactDetails?.phone || '',
            },
          })
          setShowForm(true)
        }
      })
      .catch((requestError) => {
        if (active) setLoadError(requestError.message || 'Application status could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [reload])

  function retryStatus() {
    setLoading(true)
    setLoadError('')
    setReload((value) => value + 1)
  }

  function updateContact(field, value) {
    setForm((current) => ({
      ...current,
      contactDetails: { ...current.contactDetails, [field]: value },
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSubmitting(true)
    setMessage('')
    setError('')
    try {
      const applicationData = {
        storeName: form.storeName.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        contactDetails: {
          name: form.contactDetails.name.trim(),
          email: form.contactDetails.email.trim(),
          phone: form.contactDetails.phone.trim(),
        },
      }
      const result = application?.status === 'NEEDS_INFO'
        ? await resubmitVendorApplication(application.id, applicationData)
        : await submitVendorApplication(applicationData)
      setApplication(result)
      setShowForm(false)
      setForm(EMPTY_FORM)
      setMessage(application?.status === 'NEEDS_INFO'
        ? 'Your corrected application has been resubmitted for review.'
        : 'Your vendor application has been submitted for review.')
    } catch (requestError) {
      setError(requestError.message || 'Your application could not be submitted. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (!apiConfigured) {
    return <main className="vendor-application-page"><section className="vendor-application-card"><p className="vendor-application-error" role="alert">The application service is not connected right now.</p></section></main>
  }

  if (loading) {
    return <main className="vendor-application-page"><section className="vendor-application-card"><p role="status">Loading your application status…</p></section></main>
  }

  if (loadError) {
    return (
      <main className="vendor-application-page">
        <section className="vendor-application-card">
          <p className="vendor-application-error" role="alert">{loadError}</p>
          <button className="button button-primary" type="button" onClick={retryStatus}>Try again</button>
        </section>
      </main>
    )
  }

  if (application && !showForm) {
    const statusLabels = {
      PENDING: 'Under review',
      APPROVED: 'Approved',
      REJECTED: 'Not approved',
      NEEDS_INFO: 'Corrections requested',
    }
    return (
      <main className="vendor-application-page">
        <section className="vendor-application-card" aria-labelledby="vendor-application-title">
          <span className="vendor-application-eyebrow">UVS PRIME MARKETPLACE</span>
          <h1 id="vendor-application-title">Vendor application status</h1>
          {message && <p className="vendor-application-message" role="status">{message}</p>}
          <p className="vendor-application-status"><strong>{statusLabels[application.status] || application.status}</strong></p>
          {application.submittedAt && <p>Submitted: {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(application.submittedAt))}</p>}
          {application.decisionReason && <p className="vendor-application-decision-reason">{application.decisionReason}</p>}
          {application.vendorId && <p>Your approved vendor account is linked and ready for access.</p>}
          {application.status === 'REJECTED' && (
            <button type="button" className="button button-primary" onClick={() => { setShowForm(true); setMessage(''); setError('') }}>
              Submit a new application
            </button>
          )}
        </section>
      </main>
    )
  }

  return (
    <main className="vendor-application-page">
      <section className="vendor-application-card" aria-labelledby="vendor-application-title">
        <span className="vendor-application-eyebrow">UVS PRIME MARKETPLACE</span>
        <h1 id="vendor-application-title">{application?.status === 'NEEDS_INFO' ? 'Update your vendor application' : 'Apply to become a vendor'}</h1>
        <p>{application?.status === 'NEEDS_INFO'
          ? 'Update the requested information and resubmit your application for review.'
          : 'Share your store and contact details. Our marketplace team will review your application.'}</p>
        {application?.status === 'NEEDS_INFO' && application.decisionReason && <p className="vendor-application-decision-reason">{application.decisionReason}</p>}
        {message && <p className="vendor-application-message" role="status">{message}</p>}
        {error && <p className="vendor-application-error" role="alert">{error}</p>}
        <form className="vendor-application-form" onSubmit={handleSubmit}>
          <label htmlFor="vendor-store-name">Store name</label>
          <input
            id="vendor-store-name"
            name="storeName"
            autoComplete="organization"
            minLength={2}
            maxLength={120}
            required
            value={form.storeName}
            onChange={(event) => setForm((current) => ({ ...current, storeName: event.target.value }))}
          />

          <label htmlFor="vendor-gstin">GSTIN</label>
          <input
            id="vendor-gstin"
            name="gstin"
            autoComplete="off"
            autoCapitalize="characters"
            minLength={15}
            maxLength={15}
            pattern="[A-Za-z0-9]{15}"
            title="Enter a 15-character GSTIN."
            required
            value={form.gstin}
            onChange={(event) => setForm((current) => ({ ...current, gstin: event.target.value.toUpperCase() }))}
          />

          <label htmlFor="vendor-contact-name">Contact name</label>
          <input
            id="vendor-contact-name"
            name="contactName"
            autoComplete="name"
            minLength={2}
            maxLength={100}
            required
            value={form.contactDetails.name}
            onChange={(event) => updateContact('name', event.target.value)}
          />

          <label htmlFor="vendor-contact-email">Contact email</label>
          <input
            id="vendor-contact-email"
            name="contactEmail"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={form.contactDetails.email}
            onChange={(event) => updateContact('email', event.target.value)}
          />

          <label htmlFor="vendor-contact-phone">Contact phone</label>
          <input
            id="vendor-contact-phone"
            name="contactPhone"
            type="tel"
            autoComplete="tel"
            pattern="\+?[0-9]{10,14}"
            title="Enter 10 to 14 digits, optionally beginning with +."
            required
            value={form.contactDetails.phone}
            onChange={(event) => updateContact('phone', event.target.value)}
          />

          <button className="button button-primary" type="submit" disabled={!apiConfigured || submitting}>
            {submitting ? 'Submitting…' : application?.status === 'NEEDS_INFO' ? 'Resubmit corrections' : 'Submit application'}
          </button>
        </form>
      </section>
    </main>
  )
}
