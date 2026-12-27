import { useState } from 'react'
import { changeAdminPassword, updateAdminAccount } from './api/admin.api'
import './AdminSettings.css'

export default function AdminAccountSecurity({ identity, onCredentialsChanged }) {
  const [profile, setProfile] = useState({ name: identity.name, email: identity.email })
  const [profilePassword, setProfilePassword] = useState('')
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [visible, setVisible] = useState({})
  const [saving, setSaving] = useState('')
  const [feedback, setFeedback] = useState(null)

  async function saveProfile(event) {
    event.preventDefault()
    setFeedback(null)
    setSaving('profile')
    try {
      const result = await updateAdminAccount({ ...profile, currentPassword: profilePassword })
      setProfilePassword('')
      if (result.reauthenticate) {
        onCredentialsChanged(result.message)
        return
      }
      onCredentialsChanged(null, result.user)
      setFeedback({ kind: 'success', message: result.message })
    } catch (error) {
      setFeedback({ kind: 'error', message: error.message || 'Account details could not be saved.' })
    } finally {
      setSaving('')
    }
  }

  async function changePassword(event) {
    event.preventDefault()
    setFeedback(null)
    const { newPassword, confirmPassword } = passwords
    const passwordBytes = new TextEncoder().encode(newPassword).length
    if (newPassword.length < 8 || newPassword.length > 72 || passwordBytes > 72) {
      setFeedback({ kind: 'error', message: 'Your new password must be 8–72 characters and no more than 72 UTF-8 bytes.' })
      return
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ kind: 'error', message: 'New password and confirmation do not match.' })
      return
    }
    setSaving('password')
    try {
      const result = await changeAdminPassword(passwords)
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' })
      onCredentialsChanged(result.message)
    } catch (error) {
      setFeedback({ kind: 'error', message: error.message || 'Password could not be updated.' })
    } finally {
      setSaving('')
    }
  }

  function passwordField(name, label, value, onChange, autocomplete, required = true) {
    return (
      <label className="admin-password-field" htmlFor={`account-${name}`}>
        <span>{label}</span>
        <span className="admin-password-input">
          <input
            id={`account-${name}`}
            type={visible[name] ? 'text' : 'password'}
            value={value}
            onChange={onChange}
            autoComplete={autocomplete}
            required={required}
            disabled={Boolean(saving)}
          />
          <button type="button" aria-label={`${visible[name] ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={Boolean(visible[name])} onClick={() => setVisible((current) => ({ ...current, [name]: !current[name] }))}>
            {visible[name] ? 'Hide' : 'Show'}
          </button>
        </span>
      </label>
    )
  }

  return (
    <section className="admin-settings">
      {feedback && <div className={`admin-settings-feedback is-${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.message}</div>}
      <article className="admin-settings-card admin-password-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">ADMIN PROFILE</p><h2>Name and login email</h2><p>Confirm your current password to save account details. Changing your email signs out all active sessions.</p></div>
        </header>
        <form onSubmit={saveProfile}>
          <div className="admin-password-fields">
            <label className="admin-password-field">Admin name<input className="admin-account-text-input" autoComplete="name" required minLength={2} maxLength={100} value={profile.name} onChange={(event) => setProfile((current) => ({ ...current, name: event.target.value }))} disabled={Boolean(saving)} /></label>
            <label className="admin-password-field">Login email<input className="admin-account-text-input" type="email" autoComplete="email" required maxLength={254} value={profile.email} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} disabled={Boolean(saving)} /><small>The User ID is a database identity and is not editable; sign in using this email.</small></label>
            {passwordField('profileCurrentPassword', 'Current Password', profilePassword, (event) => setProfilePassword(event.target.value), 'current-password')}
          </div>
          <div className="admin-settings-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={Boolean(saving)}>{saving === 'profile' ? 'Saving…' : 'Save account details'}</button></div>
        </form>
      </article>
      <article className="admin-settings-card admin-password-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">PASSWORD SECURITY</p><h2>Change password</h2><p>After a successful change, all sessions are signed out and you must log in again.</p></div>
        </header>
        <form onSubmit={changePassword}>
          <div className="admin-password-fields">
            {passwordField('passwordCurrentPassword', 'Current Password', passwords.currentPassword, (event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value })), 'current-password')}
            {passwordField('newPassword', 'New Password', passwords.newPassword, (event) => setPasswords((current) => ({ ...current, newPassword: event.target.value })), 'new-password')}
            <small className="admin-password-policy">Use 8–72 characters and no more than 72 UTF-8 bytes.</small>
            {passwordField('confirmPassword', 'Confirm New Password', passwords.confirmPassword, (event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value })), 'new-password')}
          </div>
          <div className="admin-settings-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={Boolean(saving)}>{saving === 'password' ? 'Updating…' : 'Update password'}</button></div>
        </form>
      </article>
    </section>
  )
}
