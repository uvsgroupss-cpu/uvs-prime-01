import { useEffect, useRef, useState } from 'react'
import { apiConfigured } from './api/client'
import { loginCustomer, loginWithGoogle, registerCustomer } from './api/auth.api'
import { validateAuthForm } from './auth-validation'
import { runAuthenticationFlow } from './login-flow'
import BrandLogo from './BrandLogo'
import './Login.css'

const GOOGLE_SCRIPT_URL = 'https://accounts.google.com/gsi/client'

function getLoginErrorMessage(error, registering) {
  if (error.status === 0) return 'We couldn’t reach account services. Please try again shortly.'
  if (error.status === 503) return error.message || 'Account services are temporarily unavailable. Please try again shortly.'
  if (!registering && error.status === 401) return 'We couldn’t verify those sign-in details. Check them and try again.'
  if (registering && error.status === 409) return 'We couldn’t create your account with those details. Check them or sign in if you already have an account.'
  return registering
    ? 'We couldn’t create your account right now. Please check your details and try again.'
    : 'We couldn’t sign you in right now. Please check your details and try again.'
}

function getAuthenticationCallbackErrorMessage(registering) {
  return registering
    ? 'Your account was created, but we couldn’t finish signing you in. Please sign in again.'
    : 'Your sign-in succeeded, but we couldn’t finish opening your account. Please try again.'
}

function GoogleMark() {
  return (
    <svg className="prime-login-google-mark" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 4)" />
      <path fill="#4285F4" d="M47.5 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h13.18a11.3 11.3 0 0 1-4.89 7.41l7.98 6.19c4.66-4.3 7.23-10.63 7.23-18.07Z" transform="translate(0 1)" />
      <path fill="#FBBC05" d="M10.54 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a23.9 23.9 0 0 0 0 21.56l7.98-6.19Z" transform="translate(0 2)" />
      <path fill="#34A853" d="M24 48c6.47 0 11.91-2.13 15.88-5.79l-7.98-6.19c-2.21 1.49-5.05 2.38-7.9 2.38-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
    </svg>
  )
}

export default function Login({ route = '/login', navigate, onAuthenticated }) {
  const registering = route === '/register'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const googleButton = useRef(null)
  const submittingRef = useRef(false)
  const onAuthenticatedRef = useRef(onAuthenticated)
  const googleClientConfigured = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID)
  const googleUnavailableMessage = !apiConfigured
    ? 'Google sign-in is unavailable because account services are not configured.'
    : !googleClientConfigured
      ? 'Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID to a valid OAuth Web client ID and add this site origin to its authorized JavaScript origins.'
      : ''

  useEffect(() => {
    onAuthenticatedRef.current = onAuthenticated
  }, [onAuthenticated])

  useEffect(() => {
    if (!apiConfigured || !googleClientConfigured || !googleButton.current) return undefined

    let active = true
    let script = document.querySelector(`script[src="${GOOGLE_SCRIPT_URL}"]`)
    const handleCredential = async ({ credential }) => {
      if (!active) return
      setFeedback(null)
      setLoading(true)
      try {
        const outcome = await runAuthenticationFlow(
          () => loginWithGoogle(credential),
          onAuthenticatedRef.current,
        )
        if (!active) return
        if (outcome.type === 'request-error') {
          setFeedback({ type: 'error', message: 'Google sign-in could not be completed. Please try again.' })
        } else if (outcome.type === 'callback-error') {
          setFeedback({ type: 'error', message: getAuthenticationCallbackErrorMessage(false) })
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    const renderGoogleButton = () => {
      if (!active || !googleButton.current || !window.google?.accounts?.id) return
      window.google.accounts.id.initialize({
        client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID,
        callback: handleCredential,
        auto_select: false,
      })
      window.google.accounts.id.renderButton(googleButton.current, {
        type: 'icon',
        theme: 'outline',
        size: 'large',
        shape: 'circle',
      })
    }

    if (window.google?.accounts?.id) {
      renderGoogleButton()
    } else {
      if (!script) {
        script = document.createElement('script')
        script.src = GOOGLE_SCRIPT_URL
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', renderGoogleButton)
      script.addEventListener('error', () => {
        if (active) setFeedback({ type: 'error', message: 'Google sign-in could not be loaded. Please try again.' })
      }, { once: true })
    }

    return () => {
      active = false
      script?.removeEventListener('load', renderGoogleButton)
    }
  }, [googleClientConfigured])

  useEffect(() => {
    setFieldErrors({})
    setFeedback(null)
  }, [route])

  function clearFieldError(field) {
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (loading || submittingRef.current) return
    setFeedback(null)

    const validationErrors = validateAuthForm({
      mode: registering ? 'register' : 'login',
      name,
      email,
      password,
    })
    setFieldErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) {
      return
    }

    if (!apiConfigured) {
      setFeedback({ type: 'error', message: 'Account services are unavailable. Please try again shortly.' })
      return
    }

    submittingRef.current = true
    setLoading(true)
    try {
      const outcome = await runAuthenticationFlow(
        () => registering
          ? registerCustomer({ name: name.trim(), email: email.trim(), password })
          : loginCustomer({ email: email.trim(), password }),
        onAuthenticated,
      )
      if (outcome.type === 'request-error') {
        setFeedback({ type: 'error', message: getLoginErrorMessage(outcome.error, registering) })
      } else if (outcome.type === 'callback-error') {
        setFeedback({ type: 'error', message: getAuthenticationCallbackErrorMessage(registering) })
      }
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  function changeMode(event, path) {
    event.preventDefault()
    navigate(path)
  }

  return (
    <main className="prime-login">
      <div className="prime-login-shell">
        <section className="prime-login-card" aria-labelledby="prime-login-title">
          <div className="prime-login-brand" aria-label="UVS Prime home">
            <a href="/" onClick={(event) => changeMode(event, '/')}>
              <BrandLogo variant="auth" storeName="UVS Prime" />
            </a>
          </div>

          <header className="prime-login-header">
            <h1 id="prime-login-title">{registering ? 'Create your account' : 'Welcome Back'}</h1>
            <p>
              {registering
                ? 'Create an account to keep shopping with UVS Prime.'
                : 'Sign in to continue shopping with UVS Prime.'}
            </p>
          </header>

          <form className="prime-login-form" onSubmit={handleSubmit} noValidate aria-busy={loading}>
            {registering && (
              <label htmlFor="prime-login-name">
                Full name
                <input
                  id="prime-login-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  minLength={2}
                  maxLength={100}
                  placeholder="How should we call you?"
                  value={name}
                  onChange={(event) => { setName(event.target.value); clearFieldError('name') }}
                  required
                  aria-invalid={Boolean(fieldErrors.name) || undefined}
                  aria-describedby={[fieldErrors.name ? 'prime-login-name-error' : '', feedback ? 'prime-login-feedback' : ''].filter(Boolean).join(' ') || undefined}
                />
                {fieldErrors.name && (
                  <span id="prime-login-name-error" className="prime-login-field-error" role="alert">
                    {fieldErrors.name}
                  </span>
                )}
              </label>
            )}

            <label htmlFor="prime-login-email">
              Email address
              <input
                id="prime-login-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                placeholder="you@example.com"
                value={email}
                onChange={(event) => { setEmail(event.target.value); clearFieldError('email') }}
                required
                aria-invalid={Boolean(fieldErrors.email) || undefined}
                aria-describedby={[fieldErrors.email ? 'prime-login-email-error' : '', feedback ? 'prime-login-feedback' : ''].filter(Boolean).join(' ') || undefined}
              />
              {fieldErrors.email && (
                <span id="prime-login-email-error" className="prime-login-field-error" role="alert">
                  {fieldErrors.email}
                </span>
              )}
            </label>

            <label htmlFor="prime-login-password" className="prime-login-password-field">
              <span className="prime-login-label-row">
                <span>Password</span>
                {!registering && (
                  <button className="prime-login-text-link prime-login-forgot" type="button" onClick={() => navigate('/forgot-password')}>
                    Forgot password?
                  </button>
                )}
              </span>
              <div className="prime-login-password">
                <input
                  id="prime-login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  minLength={8}
                  maxLength={72}
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(event) => { setPassword(event.target.value); clearFieldError('password') }}
                  required
                  aria-invalid={Boolean(fieldErrors.password) || undefined}
                  aria-describedby={[fieldErrors.password ? 'prime-login-password-error' : '', feedback ? 'prime-login-feedback' : ''].filter(Boolean).join(' ') || undefined}
                />
                <button
                  className="prime-login-password-toggle"
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >{showPassword ? 'Hide' : 'Show'}</button>
              </div>
              {fieldErrors.password && (
                <span id="prime-login-password-error" className="prime-login-field-error" role="alert">
                  {fieldErrors.password}
                </span>
              )}
            </label>

            {feedback && (
              <p id="prime-login-feedback" className={`prime-login-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>
                {feedback.message}
              </p>
            )}

            <button className="prime-login-submit" type="submit" disabled={loading}>
              <span className={`prime-login-submit-spinner${loading ? ' is-visible' : ''}`} aria-hidden="true" />
              <span className="prime-login-submit-label">
                {loading ? (registering ? 'Creating account...' : 'Signing in...') : (registering ? 'Create Account' : 'Sign In')}
              </span>
            </button>
          </form>

          <div className="prime-login-google-wrap" role="group" aria-label="Continue with Google">
            {apiConfigured && googleClientConfigured ? (
              <div
                ref={googleButton}
                className="prime-login-google-button"
                aria-label="Continue with Google"
                title="Continue with Google"
              />
            ) : (
              <button
                className="prime-login-google-fallback"
                type="button"
                aria-label="Continue with Google"
                title={googleUnavailableMessage}
                disabled
              >
                <GoogleMark />
              </button>
            )}
          </div>
          {googleUnavailableMessage && (
            <p className="prime-login-google-unavailable" role="status">
              {googleUnavailableMessage}
            </p>
          )}

          <p className="prime-login-switch">
            {registering ? 'Already have an account?' : 'New to UVS Prime?'}{' '}
            <a href={registering ? '/login' : '/register'} onClick={(event) => changeMode(event, registering ? '/login' : '/register')}>
              {registering ? 'Sign in' : 'Create an account'}
            </a>
          </p>
        </section>
      </div>
    </main>
  )
}
