import assert from 'node:assert/strict'
import test from 'node:test'
import {
  validateAuthForm,
  validateEmailAddress,
  validateFullName,
  validatePasswordInput,
  validateResetPasswordForm,
} from './auth-validation.js'

test('validateEmailAddress rejects blank, malformed, and overly long emails', () => {
  assert.equal(validateEmailAddress(''), 'Enter your email address.')
  assert.equal(validateEmailAddress('   '), 'Enter your email address.')
  assert.equal(validateEmailAddress('not-an-email'), 'Enter a valid email address.')
  assert.equal(validateEmailAddress('user@'), 'Enter a valid email address.')
  assert.equal(validateEmailAddress('a'.repeat(250) + '@b.com'), 'Enter a valid email address.')
  assert.equal(validateEmailAddress('', { adminLogin: true }), 'Enter your Admin email address.')
  assert.equal(validateEmailAddress('bad', { adminLogin: true }), 'Enter a valid Admin email address.')
  assert.equal(validateEmailAddress('buyer@example.com'), '')
  assert.equal(validateEmailAddress('  buyer@example.com  '), '')
})

test('validatePasswordInput enforces required, min 8 chars, and max 72 UTF-8 bytes', () => {
  assert.equal(validatePasswordInput(''), 'Enter your password.')
  assert.equal(validatePasswordInput('short'), 'Password must be at least 8 characters.')
  assert.equal(validatePasswordInput('a'.repeat(73)), 'Password must be 72 bytes or fewer.')
  // 25 3-byte UTF-8 characters = 75 bytes > 72 bytes despite length 25
  assert.equal(validatePasswordInput('₹'.repeat(25)), 'Password must be 72 bytes or fewer.')
  assert.equal(validatePasswordInput('validPass1'), '')
  assert.equal(validatePasswordInput('short', { mode: 'reset' }), 'Choose a password of at least 8 characters.')
})

test('validateFullName requires 2-100 trimmed characters', () => {
  assert.equal(validateFullName('  '), 'Enter your full name to create an account.')
  assert.equal(validateFullName('A'), 'Full name must be at least 2 characters.')
  assert.equal(validateFullName('A'.repeat(101)), 'Full name must be 100 characters or fewer.')
  assert.equal(validateFullName('Asha Rao'), '')
})

test('validateAuthForm checks fields according to login, register, and forgot modes', () => {
  assert.deepEqual(
    validateAuthForm({ mode: 'login', email: 'bad', password: '123' }),
    {
      email: 'Enter a valid email address.',
      password: 'Password must be at least 8 characters.',
    },
  )
  assert.deepEqual(
    validateAuthForm({ mode: 'register', name: 'A', email: '', password: '' }),
    {
      name: 'Full name must be at least 2 characters.',
      email: 'Enter your email address.',
      password: 'Enter your password.',
    },
  )
  assert.deepEqual(
    validateAuthForm({ mode: 'forgot', email: 'buyer@example.com', password: '' }),
    {},
  )
  assert.deepEqual(
    validateAuthForm({ mode: 'forgot', email: 'bad-email', password: '' }),
    { email: 'Enter a valid email address.' },
  )
})

test('validateResetPasswordForm validates 64-char hex code, new password, and confirmation', () => {
  const validCode = 'a1b2c3d4'.repeat(8)
  assert.deepEqual(
    validateResetPasswordForm({ resetCode: '', password: '', confirmation: '' }),
    {
      resetCode: 'Enter the one-time reset code from your email.',
      password: 'Enter a new password.',
      confirmation: 'Confirm your new password.',
    },
  )
  assert.deepEqual(
    validateResetPasswordForm({ resetCode: 'not-hex', password: 'NewPassword1', confirmation: 'Mismatch1' }),
    {
      resetCode: 'Enter the valid 64-character reset code from your email.',
      confirmation: 'Your passwords do not match.',
    },
  )
  assert.deepEqual(
    validateResetPasswordForm({ resetCode: `  ${validCode}  `, password: 'NewPassword1', confirmation: 'NewPassword1' }),
    {},
  )
})
