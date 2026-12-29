const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const RESET_CODE_PATTERN = /^[a-f0-9]{64}$/i
const textEncoder = new TextEncoder()

export function utf8ByteLength(value) {
  return textEncoder.encode(String(value ?? '')).length
}

export function validateEmailAddress(rawEmail, { adminLogin = false } = {}) {
  const email = String(rawEmail ?? '').trim()
  if (!email) {
    return adminLogin ? 'Enter your Admin email address.' : 'Enter your email address.'
  }
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return adminLogin ? 'Enter a valid Admin email address.' : 'Enter a valid email address.'
  }
  return ''
}

export function validatePasswordInput(rawPassword, { mode = 'login' } = {}) {
  const password = String(rawPassword ?? '')
  if (!password) {
    return mode === 'reset' ? 'Enter a new password.' : 'Enter your password.'
  }
  if (password.length < 8) {
    return mode === 'reset'
      ? 'Choose a password of at least 8 characters.'
      : 'Password must be at least 8 characters.'
  }
  if (utf8ByteLength(password) > 72) {
    return 'Password must be 72 bytes or fewer.'
  }
  return ''
}

export function validateFullName(rawName) {
  const name = String(rawName ?? '').trim()
  if (!name) return 'Enter your full name to create an account.'
  if (name.length < 2) return 'Full name must be at least 2 characters.'
  if (name.length > 100) return 'Full name must be 100 characters or fewer.'
  return ''
}

export function validateAuthForm({ mode = 'login', name = '', email = '', password = '', adminLogin = false } = {}) {
  const errors = {}
  if (mode === 'register') {
    const nameError = validateFullName(name)
    if (nameError) errors.name = nameError
  }
  const emailError = validateEmailAddress(email, { adminLogin })
  if (emailError) errors.email = emailError
  if (mode !== 'forgot') {
    const passwordError = validatePasswordInput(password, { mode })
    if (passwordError) errors.password = passwordError
  }
  return errors
}

export function validateResetPasswordForm({ resetCode = '', password = '', confirmation = '' } = {}) {
  const errors = {}
  const trimmedCode = String(resetCode ?? '').trim()
  if (!trimmedCode) {
    errors.resetCode = 'Enter the one-time reset code from your email.'
  } else if (!RESET_CODE_PATTERN.test(trimmedCode)) {
    errors.resetCode = 'Enter the valid 64-character reset code from your email.'
  }
  const passwordError = validatePasswordInput(password, { mode: 'reset' })
  if (passwordError) errors.password = passwordError
  if (!String(confirmation ?? '')) {
    errors.confirmation = 'Confirm your new password.'
  } else if (password !== confirmation) {
    errors.confirmation = 'Your passwords do not match.'
  }
  return errors
}
