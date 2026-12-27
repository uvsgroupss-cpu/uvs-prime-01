import { useRef, useState } from 'react'
import { apiRequest } from './api/client'
import BrandLogo from './BrandLogo'
import './AdminSettings.css'

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  setupKey: '',
  confirmDatabaseName: '',
  confirmProjectReference: '',
}

export default function AdminSetupPage({ navigate, developmentSetup = false }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [visible, setVisible] = useState({})
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const submittingRef = useRef(false)

  function update(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
    setFieldErrors((current) => {
      const next = { ...current }
      delete next[name]
      if (name === 'password' || name === 'confirmPassword') delete next.confirmPassword
      return next
    })
    setFeedback(null)
  }

  function validate(event) {
    const errors = {}
    const emailInput = event.currentTarget.elements.namedItem('email')
    const databaseLabel = developmentSetup ? 'Development' : 'Staging'

    if (form.name.trim().length < 2) errors.name = 'Enter a name with at least 2 characters.'
    else if (form.name.trim().length > 100) errors.name = 'Name must be 100 characters or fewer.'
    if (!emailInput?.validity.valid || form.email.length > 254) errors.email = 'Enter a valid login email.'
    if (!form.confirmDatabaseName.trim()) errors.confirmDatabaseName = `Confirm the ${databaseLabel} database name.`
    else if (form.confirmDatabaseName.trim().length > 63) errors.confirmDatabaseName = 'Database name must be 63 characters or fewer.'
    if (!developmentSetup && !form.confirmProjectReference.trim()) {
      errors.confirmProjectReference = 'Confirm the approved Supabase project reference.'
    } else if (form.confirmProjectReference.length > 20) {
      errors.confirmProjectReference = 'Project reference must be 20 characters or fewer.'
    }
    if (form.password.length < 8) errors.password = 'Password must be at least 8 characters.'
    else if (form.password.length > 72 || new TextEncoder().encode(form.password).length > 72) {
      errors.password = 'Password must be no more than 72 characters or 72 UTF-8 bytes.'
    }
    if (!form.confirmPassword) errors.confirmPassword = 'Confirm the administrator password.'
    else if (form.password !== form.confirmPassword) errors.confirmPassword = 'Password and confirmation do not match.'
    if (!form.setupKey) errors.setupKey = 'Enter the one-time setup authorization key.'

    setFieldErrors(errors)
    if (Object.keys(errors).length) {
      const firstInvalid = event.currentTarget.elements.namedItem(Object.keys(errors)[0])
      if (typeof firstInvalid?.focus === 'function') firstInvalid.focus()
      return false
    }
    return true
  }

  async function submit(event) {
    event.preventDefault()
    setFeedback(null)
    if (submittingRef.current || !validate(event)) return

    submittingRef.current = true
    setSubmitting(true)
    try {
      const result = await apiRequest(developmentSetup
        ? '/auth/admin-setup-development'
        : '/auth/admin-setup', {
        method: 'POST',
        headers: { 'X-Admin-Setup-Key': form.setupKey },
        body: {
          name: form.name,
          email: form.email,
          password: form.password,
          confirmPassword: form.confirmPassword,
          confirmDatabaseName: form.confirmDatabaseName,
          confirmProjectReference: form.confirmProjectReference,
        },
      })
      setForm((current) => ({ ...current, password: '', confirmPassword: '', setupKey: '' }))
      setVisible({})
      setFeedback({ kind: 'success', message: result.message })
    } catch (error) {
      const message = typeof error?.message === 'string' ? error.message : ''
      const secrets = [form.password, form.confirmPassword, form.setupKey].filter(Boolean)
      const safeMessage = secrets.some((secret) => message.includes(secret))
        ? 'Initial administrator setup could not be completed. Verify the form and approved environment, then try again.'
        : message || 'Initial administrator setup is unavailable.'
      setFeedback({ kind: 'error', message: safeMessage })
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  function fieldError(name) {
    return fieldErrors[name] && (
      <span className="admin-setup-field-error" id={`setup-${name}-error`} role="alert">
        {fieldErrors[name]}
      </span>
    )
  }

  function textField({ name, label, type = 'text', autoComplete = 'off', maxLength, placeholder, required = true, className = '' }) {
    const error = fieldErrors[name]
    return (
      <div className="admin-setup-field">
        <label htmlFor={`setup-${name}`}>{label}</label>
        <input
          id={`setup-${name}`}
          name={name}
          type={type}
          autoComplete={autoComplete}
          maxLength={maxLength}
          placeholder={placeholder}
          value={form[name]}
          onChange={update}
          required={required}
          disabled={submitting}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `setup-${name}-error` : undefined}
          className={className}
        />
        {fieldError(name)}
      </div>
    )
  }

  function passwordField(name, label) {
    const error = fieldErrors[name]
    return (
      <div className="admin-setup-field">
        <label htmlFor={`setup-${name}`}>{label}</label>
        <div className={`admin-setup-secret-control${error ? ' is-invalid' : ''}${submitting ? ' is-disabled' : ''}`}>
          <input
            id={`setup-${name}`}
            name={name}
            type={visible[name] ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={form[name]}
            onChange={update}
            required
            disabled={submitting}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `setup-${name}-error` : undefined}
          />
          <button
            type="button"
            className="admin-setup-visibility"
            aria-label={`${visible[name] ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            aria-pressed={Boolean(visible[name])}
            aria-controls={`setup-${name}`}
            onClick={() => setVisible((current) => ({ ...current, [name]: !current[name] }))}
            disabled={submitting}
          >
            {visible[name] ? 'Hide' : 'Show'}
          </button>
        </div>
        {fieldError(name)}
      </div>
    )
  }

  return (
    <main className="admin-login-page admin-setup-page">
      <section className="admin-login-card admin-setup-card" aria-labelledby="admin-setup-title">
        <a className="admin-login-brand" href="/admin/login" onClick={(event) => { event.preventDefault(); navigate('/admin/login') }} aria-label="UVS Prime admin sign in">
          <BrandLogo variant="auth" />
        </a>
        <header className="admin-setup-heading">
          <span className="admin-setup-badge"><span aria-hidden="true" />OWNER AUTHORIZED · ONE-TIME SETUP</span>
          <h1 id="admin-setup-title">Initial Admin Setup</h1>
          <p>Securely configure your UVS Prime administrator account.</p>
          <p className="admin-setup-environment">
            {developmentSetup
              ? 'This setup is restricted to the approved Development environment.'
              : 'This setup is restricted to the approved Preview/Staging environment.'}
          </p>
        </header>

        <form className="admin-login-form admin-setup-form" onSubmit={submit} noValidate>
          <section className="admin-setup-group" aria-labelledby="admin-setup-information">
            <h2 id="admin-setup-information">Administrator Information</h2>
            {textField({
              name: 'name',
              label: 'Admin full name',
              autoComplete: 'name',
              maxLength: 100,
              placeholder: 'Enter the administrator’s full name',
            })}
            {textField({
              name: 'email',
              label: 'Login email',
              type: 'email',
              autoComplete: 'email',
              maxLength: 254,
              placeholder: 'name@company.com',
            })}
          </section>

          <section className="admin-setup-environment-panel" aria-labelledby="admin-setup-target">
            <div className="admin-setup-panel-heading">
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M12 3 19 6v5c0 4.5-2.9 8-7 10-4.1-2-7-5.5-7-10V6l7-3Z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <div>
                <h2 id="admin-setup-target">Target Environment Verification</h2>
                <p>Verify the database environment before creating the initial administrator.</p>
              </div>
            </div>
            <p className="admin-setup-warning"><strong>Production must never be selected.</strong> Confirm only the approved {developmentSetup ? 'Development' : 'Preview/Staging'} target.</p>
            {textField({
              name: 'confirmDatabaseName',
              label: `Confirm ${developmentSetup ? 'Development' : 'Staging'} database name`,
              maxLength: 63,
              placeholder: 'Enter the exact database name',
            })}
            {textField({
              name: 'confirmProjectReference',
              label: 'Confirm Supabase project reference',
              maxLength: 20,
              placeholder: 'Enter the approved project reference',
              required: !developmentSetup,
            })}
          </section>

          <section className="admin-setup-group" aria-labelledby="admin-setup-security">
            <h2 id="admin-setup-security">Account Security</h2>
            {passwordField('password', 'Password')}
            {passwordField('confirmPassword', 'Confirm password')}
            <div className="admin-setup-field">
              <label htmlFor="setup-setupKey">One-time setup authorization key</label>
              <input
                id="setup-setupKey"
                name="setupKey"
                type="password"
                autoComplete="off"
                spellCheck="false"
                className="admin-setup-key-input"
                value={form.setupKey}
                onChange={update}
                required
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.setupKey)}
                aria-describedby={fieldErrors.setupKey ? 'setup-setupKey-error' : undefined}
              />
              {fieldError('setupKey')}
            </div>
          </section>

          {feedback && (
            <p className={`admin-setup-feedback ${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
              {feedback.message}
            </p>
          )}
          <button className="admin-login-submit admin-setup-submit" type="submit" disabled={submitting}>
            {submitting
              ? <><span className="admin-setup-spinner" aria-hidden="true" />Creating administrator...</>
              : 'Create Initial Admin'}
          </button>
        </form>

        <a className="admin-login-back" href="/admin/login" onClick={(event) => { event.preventDefault(); navigate('/admin/login') }}>Back to Admin Sign In</a>
      </section>
    </main>
  )
}
