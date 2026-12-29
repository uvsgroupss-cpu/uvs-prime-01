import { useEffect, useRef, useState } from 'react'
import { apiConfigured as configuredApi } from '../api/client'
import { loginAdmin, loginCustomer, registerCustomer, requestPasswordReset, resetPassword } from '../api/auth.api'
import { validateAuthForm, validateResetPasswordForm } from '../auth-validation'
import BrandLogo from '../BrandLogo'
import { PageLink, PageHeading } from './PageLayout'

export function AuthPage({ route, navigate, onAuthenticated, adminLogin = false, adminRecovery = false }) {
  const mode = route === '/register' ? 'register' : ['/forgot-password', '/admin/forgot-password'].includes(route) ? 'forgot' : 'login'
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [googleSignInMessage, setGoogleSignInMessage] = useState('')
  const submittingRef = useRef(false)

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
    const fullName = String(new FormData(event.currentTarget).get('fullName') || '')
    const trimmedEmail = email.trim()
    const validationErrors = validateAuthForm({
      mode,
      name: fullName,
      email: trimmedEmail,
      password,
      adminLogin,
    })
    setFieldErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) {
      return
    }
    submittingRef.current = true
    setLoading(true)
    if (configuredApi) {
      try {
        if (mode === 'forgot') {
          const result = await requestPasswordReset(trimmedEmail, { adminRecovery })
          setFeedback({ type: 'success', message: result.message })
        } else {
          const result = adminLogin
            ? await loginAdmin({ identifier: trimmedEmail, password })
            : mode === 'register'
              ? await registerCustomer({ name: fullName.trim(), email: trimmedEmail, password })
              : await loginCustomer({ email: trimmedEmail, password })
          await onAuthenticated(result)
        }
      } catch (error) {
        setFeedback({
          type: 'error',
          message: adminLogin && error.status === 401
            ? 'Access denied. Use the email and password for an existing Admin account.'
            : adminRecovery
              ? error.message
              : error.code === 'REQUEST_TIMEOUT'
              ? 'Sign-in took too long. Please check your connection and try again.'
              : error.status === 0
              ? 'We couldn’t reach account services. Please try again shortly.'
              : error.status === 429
                ? 'Too many requests. Please wait a few minutes and try again.'
                : mode === 'login' && error.status === 401
                  ? 'We couldn’t verify those sign-in details. Check them and try again.'
                  : mode === 'register' && error.status === 409
                    ? 'We couldn’t create your account with those details. Check them or sign in if you already have an account.'
                    : mode === 'forgot'
                      ? 'We couldn’t send reset instructions right now. Please try again shortly.'
                      : 'We couldn’t complete that account request. Please try again.',
        })
      } finally {
        submittingRef.current = false
        setLoading(false)
      }
      return
    }
    submittingRef.current = false
    setLoading(false)
    setFeedback({ type: 'error', message: 'Account services are unavailable. Please try again shortly.' })
  }
  if (adminLogin) {
    return (
      <main className="admin-login-page admin-login-page--luxury">
        <section className="admin-login-card admin-login-card--luxury" aria-labelledby="admin-login-title">
          <a className="admin-login-brand" href="/" onClick={(event) => { event.preventDefault(); navigate('/') }} aria-label="UVS Prime home">
            <BrandLogo variant="auth" />
          </a>
          <div className="admin-login-heading">
            <span className="admin-login-eyebrow">UVS PRIME · ADMINISTRATION</span>
            <h1 id="admin-login-title">Welcome Back</h1>
            <p>Sign in to access your UVS Prime Admin Portal.</p>
          </div>
          <form className="admin-login-form admin-login-form--luxury" onSubmit={handleSubmit} noValidate aria-busy={loading}>
            <label htmlFor="admin-identifier">Admin email</label>
            <input
              id="admin-identifier"
              name="identifier"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(event) => { setEmail(event.target.value); clearFieldError('email') }}
              aria-invalid={Boolean(fieldErrors.email || feedback?.type === 'error') || undefined}
              aria-describedby={[fieldErrors.email ? 'admin-identifier-error' : '', feedback ? 'admin-login-feedback' : ''].filter(Boolean).join(' ') || undefined}
              required
            />
            {fieldErrors.email && <span id="admin-identifier-error" className="auth-field-error" role="alert">{fieldErrors.email}</span>}
            <label htmlFor="admin-password">Password</label>
            <div className="admin-login-password">
              <input
                id="admin-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(event) => { setPassword(event.target.value); clearFieldError('password') }}
                aria-invalid={Boolean(fieldErrors.password || feedback?.type === 'error') || undefined}
                aria-describedby={[fieldErrors.password ? 'admin-password-error' : '', feedback ? 'admin-login-feedback' : ''].filter(Boolean).join(' ') || undefined}
                required
                minLength={8}
              />
              <button
                type="button"
                className="admin-login-password-toggle"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {fieldErrors.password && <span id="admin-password-error" className="auth-field-error" role="alert">{fieldErrors.password}</span>}
            <div className="admin-login-links">
              <PageLink className="admin-login-forgot" to="/admin/forgot-password" navigate={navigate}>Forgot Password?</PageLink>
              <PageLink className="admin-login-forgot" to={import.meta.env.DEV ? '/admin/setup-development' : '/admin/setup'} navigate={navigate}>Initial owner setup</PageLink>
            </div>
            <p
              id="admin-login-feedback"
              className={`admin-login-feedback admin-login-feedback--luxury${feedback ? ` ${feedback.type}` : ''}`}
              role={feedback ? feedback.type === 'error' ? 'alert' : 'status' : undefined}
              aria-hidden={!feedback}
            >
              {feedback?.message || '\u00a0'}
            </p>
            <button className="admin-login-submit" type="submit" disabled={loading}>
              {loading ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
          <div className="admin-login-divider" aria-hidden="true"><span>OR</span></div>
          <button
            className="admin-login-google"
            type="button"
            onClick={() => setGoogleSignInMessage('Google sign-in is not available yet.')}
          >
            <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.47-4.73 7.16l7.26 5.63c4.24-3.92 6.69-9.71 6.69-17.26Z" />
              <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.54 2.56 10.78l7.97-6.19Z" />
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.26-5.63c-2.02 1.35-4.6 2.15-8.64 2.15-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
            </svg>
            <span>Continue with Google</span>
          </button>
          <p className="admin-login-google-message" role="status" aria-live="polite">
            {googleSignInMessage || '\u00a0'}
          </p>
          <p className="admin-login-security-note">
            <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20">
              <path d="M10 1.7 16 4v5.1c0 4.1-2.5 7.4-6 9.2-3.5-1.8-6-5.1-6-9.2V4l6-2.3Z" />
              <path d="m7.3 9.9 1.8 1.8 3.7-4" />
            </svg>
            <span>Secure Admin Access</span>
          </p>
          <a className="admin-login-back" href="/" onClick={(event) => { event.preventDefault(); navigate('/') }}>Back to UVS Prime</a>
        </section>
      </main>
    )
  }
  const title = mode === 'register' ? 'Create your account.' : mode === 'forgot' ? 'Reset your password.' : 'Welcome back.'
  const resetCodePath = adminRecovery ? '/admin/reset-password' : '/reset-password'
  return <main className={`auth-page auth-page--${mode}${adminLogin || adminRecovery ? ' is-admin-login' : ''}`}><div className="auth-art"><BrandLogo variant="auth" /><span className="eyebrow">{adminLogin || adminRecovery ? 'UVS PRIME · ADMINISTRATION' : 'A BETTER EVERYDAY, STARTS HERE'}</span><h1>Good things.<br /><em>Better living.</em></h1><p>{adminLogin ? 'Secure access for authorized store administrators.' : adminRecovery ? 'Secure password recovery for authorized store administrators.' : 'Thoughtful finds, lovely prices, and a little more joy in the everyday.'}</p><span className="auth-art-stamp">THE UVS<br />PRIME EDIT</span></div><section className="auth-card"><PageHeading eyebrow={adminLogin || adminRecovery ? 'ADMINISTRATOR ACCESS' : mode === 'register' ? 'JOIN THE GOOD THINGS' : 'YOUR UVS PRIME ACCOUNT'} title={title} description={adminLogin ? 'Sign in with your existing UVS Prime administrator account.' : adminRecovery ? 'Enter the registered administrator email to request a one-time reset code.' : mode === 'register' ? 'Create an account to keep all your favourites close.' : mode === 'forgot' ? 'We’ll help you get back to your account.' : 'Sign in to see your orders, saved finds and more.'} />
    <form className="auth-form" onSubmit={handleSubmit} noValidate aria-busy={loading}>{mode === 'register' && <label htmlFor="auth-full-name">Full name<input id="auth-full-name" name="fullName" required autoComplete="name" placeholder="Your name" onChange={() => clearFieldError('name')} aria-invalid={Boolean(fieldErrors.name) || undefined} aria-describedby={[fieldErrors.name ? 'auth-name-error' : '', feedback ? 'auth-feedback' : ''].filter(Boolean).join(' ') || undefined} />{fieldErrors.name && <span id="auth-name-error" className="auth-field-error" role="alert">{fieldErrors.name}</span>}</label>}<label htmlFor="auth-email">{adminLogin ? 'Admin email or User ID' : 'Email address'}<input id="auth-email" type={adminLogin ? 'text' : 'email'} required autoComplete={adminLogin ? 'username' : 'email'} maxLength={254} value={email} onChange={(event) => { setEmail(event.target.value); clearFieldError('email') }} placeholder={adminLogin ? 'Admin email or User ID' : 'you@example.com'} aria-invalid={Boolean(fieldErrors.email) || undefined} aria-describedby={[fieldErrors.email ? 'auth-email-error' : '', feedback ? 'auth-feedback' : ''].filter(Boolean).join(' ') || undefined} />{fieldErrors.email && <span id="auth-email-error" className="auth-field-error" role="alert">{fieldErrors.email}</span>}</label>
      {mode !== 'forgot' && <label htmlFor="auth-password">Password<div className="password-field"><input id="auth-password" type={showPassword ? 'text' : 'password'} required minLength="8" maxLength="72" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => { setPassword(event.target.value); clearFieldError('password') }} placeholder="At least 8 characters" aria-invalid={Boolean(fieldErrors.password) || undefined} aria-describedby={[fieldErrors.password ? 'auth-password-error' : '', feedback ? 'auth-feedback' : ''].filter(Boolean).join(' ') || undefined} /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>{showPassword ? 'Hide' : 'Show'}</button></div>{fieldErrors.password && <span id="auth-password-error" className="auth-field-error" role="alert">{fieldErrors.password}</span>}</label>}
      {mode === 'forgot' && <p className="auth-hint">One-time reset codes expire after 1 hour and can only be used once.</p>}
      {mode === 'login' && <PageLink className="auth-forgot" to="/forgot-password" navigate={navigate}>Forgot password?</PageLink>}
      {feedback && <p id="auth-feedback" className={`form-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
      <button className="button button-primary auth-submit" type="submit" disabled={loading}>{loading ? mode === 'login' ? 'Signing in…' : mode === 'register' ? 'Creating account…' : 'Sending instructions…' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send reset instructions' : adminLogin ? 'Login' : 'Sign in'}</button>
    </form>{adminLogin ? <p className="auth-switch"><PageLink to="/" navigate={navigate}>Return to the store</PageLink></p> : adminRecovery ? <p className="auth-switch">Already have a reset code? <PageLink to={resetCodePath} navigate={navigate}>Reset your password</PageLink><br /><PageLink to="/admin/login" navigate={navigate}>Return to admin sign in</PageLink></p> : mode === 'login' ? <p className="auth-switch">New to UVS Prime? <PageLink to="/register" navigate={navigate}>Create an account</PageLink></p> : mode === 'register' ? <p className="auth-switch">Already have an account? <PageLink to="/login" navigate={navigate}>Sign in</PageLink></p> : <p className="auth-switch">Already have a reset code? <PageLink to={resetCodePath} navigate={navigate}>Enter reset code</PageLink><br />Remembered your password? <PageLink to="/login" navigate={navigate}>Sign in</PageLink><br />New to UVS Prime? <PageLink to="/register" navigate={navigate}>Create an account</PageLink></p>}
  </section></main>
}

export function ResetPasswordPage({ navigate, adminRecovery = false }) {
  const token = useRef(null)
  const navigateRef = useRef(navigate)
  const submittingRef = useRef(false)
  const [resetCode, setResetCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})

  useEffect(() => { navigateRef.current = navigate }, [navigate])

  useEffect(() => {
    if (!success) return undefined
    const timer = window.setTimeout(() => navigateRef.current(adminRecovery ? '/admin/login' : '/login'), 1800)
    return () => window.clearTimeout(timer)
  }, [adminRecovery, success])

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
    if (loading || success || submittingRef.current) return
    setFeedback(null)
    const validationErrors = validateResetPasswordForm({ resetCode, password, confirmation })
    setFieldErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) {
      return
    }
    token.current = resetCode.trim()
    if (!configuredApi) {
      setFeedback({ type: 'error', message: 'Account services are unavailable. Please try again shortly.' })
      return
    }
    submittingRef.current = true
    setLoading(true)
    try {
      await resetPassword({ token: token.current, password })
      token.current = null
      setResetCode('')
      setPassword('')
      setConfirmation('')
      setFieldErrors({})
      setSuccess(true)
      setFeedback({ type: 'success', message: 'Your password has been reset. Redirecting you to sign in…' })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: adminRecovery
          ? error.message
          : error.status === 0
            ? 'We couldn’t reach account services. Please try again shortly.'
            : error.status === 429
              ? 'Too many attempts. Please wait a few minutes and try again.'
              : [400, 401, 404].includes(error.status)
                ? 'That reset code is invalid or has expired. Request a new code and try again.'
                : 'We couldn’t reset your password right now. Please try again.',
      })
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  return <main className={`auth-page auth-page--reset${adminRecovery ? ' is-admin-login' : ''}`}><div className="auth-art"><BrandLogo variant="auth" /><span className="eyebrow">{adminRecovery ? 'UVS PRIME · ADMINISTRATION' : 'A BETTER EVERYDAY, STARTS HERE'}</span><h1>Good things.<br /><em>Better living.</em></h1><p>{adminRecovery ? 'Secure password recovery for authorized store administrators.' : 'Thoughtful finds, lovely prices, and a little more joy in the everyday.'}</p><span className="auth-art-stamp">THE UVS<br />PRIME EDIT</span></div><section className="auth-card"><PageHeading eyebrow={adminRecovery ? 'ADMINISTRATOR RECOVERY' : 'YOUR ACCOUNT'} title="Choose a new password." description="Enter the one-time reset code from your registered email and choose a new password." />
    <form className="auth-form" onSubmit={handleSubmit} noValidate aria-busy={loading}><label htmlFor="auth-reset-code">One-time reset code<input id="auth-reset-code" type="text" required minLength="64" maxLength="64" autoComplete="one-time-code" placeholder="64-character reset code" value={resetCode} onChange={(event) => { setResetCode(event.target.value); clearFieldError('resetCode') }} aria-invalid={Boolean(fieldErrors.resetCode) || undefined} aria-describedby={[fieldErrors.resetCode ? 'auth-reset-code-error' : '', feedback ? 'reset-feedback' : ''].filter(Boolean).join(' ') || undefined} />{fieldErrors.resetCode && <span id="auth-reset-code-error" className="auth-field-error" role="alert">{fieldErrors.resetCode}</span>}</label><label htmlFor="auth-new-password">New password<div className="password-field"><input id="auth-new-password" type={showPassword ? 'text' : 'password'} required minLength="8" maxLength="72" autoComplete="new-password" value={password} onChange={(event) => { setPassword(event.target.value); clearFieldError('password') }} placeholder="At least 8 characters" aria-invalid={Boolean(fieldErrors.password) || undefined} aria-describedby={[fieldErrors.password ? 'auth-new-password-error' : '', feedback ? 'reset-feedback' : ''].filter(Boolean).join(' ') || undefined} /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide new password' : 'Show new password'} aria-pressed={showPassword}>{showPassword ? 'Hide' : 'Show'}</button></div>{fieldErrors.password && <span id="auth-new-password-error" className="auth-field-error" role="alert">{fieldErrors.password}</span>}</label><label htmlFor="auth-confirm-password">Confirm new password<div className="password-field"><input id="auth-confirm-password" type={showConfirmation ? 'text' : 'password'} required minLength="8" maxLength="72" autoComplete="new-password" value={confirmation} onChange={(event) => { setConfirmation(event.target.value); clearFieldError('confirmation') }} placeholder="Enter your new password again" aria-invalid={Boolean(fieldErrors.confirmation) || undefined} aria-describedby={[fieldErrors.confirmation ? 'auth-confirm-password-error' : '', feedback ? 'reset-feedback' : ''].filter(Boolean).join(' ') || undefined} /><button type="button" onClick={() => setShowConfirmation((visible) => !visible)} aria-label={showConfirmation ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={showConfirmation}>{showConfirmation ? 'Hide' : 'Show'}</button></div>{fieldErrors.confirmation && <span id="auth-confirm-password-error" className="auth-field-error" role="alert">{fieldErrors.confirmation}</span>}</label><p className="auth-hint">One-time codes expire 1 hour after they are requested.</p>{feedback && <p id="reset-feedback" className={`form-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}<button className="button button-primary auth-submit" type="submit" disabled={loading || success}>{loading ? 'Updating password…' : success ? 'Password updated' : 'Reset password'}</button></form>
    <p className="auth-switch">{adminRecovery ? <>Need another code? <PageLink to="/admin/forgot-password" navigate={navigate}>Request a new one</PageLink></> : <>Need a new reset code? <PageLink to="/forgot-password" navigate={navigate}>Request reset instructions</PageLink><br />Remembered your password? <PageLink to="/login" navigate={navigate}>Sign in</PageLink></>}</p>
  </section></main>
}
