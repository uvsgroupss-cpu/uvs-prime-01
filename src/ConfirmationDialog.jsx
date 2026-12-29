import { useEffect, useRef } from 'react'
import './ConfirmationDialog.css'

export default function ConfirmationDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  confirmDisabled = false,
  confirmUnavailableMessage = '',
  cancelLabel = 'Cancel',
  secondaryLabel,
  secondaryDisabled = false,
  recommendation,
  trustMessage,
  additionalMessage,
  className = '',
  backdropClassName = '',
  closeLabel,
  dismissOnBackdrop = true,
  initialFocus = 'cancel',
  hideIcon = false,
  tone = 'danger',
  onConfirm,
  onCancel,
  onSecondary,
}) {
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const confirmRef = useRef(null)

  useEffect(() => {
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    const dialog = dialogRef.current
    document.body.style.overflow = 'hidden'
    const initialRef = initialFocus === 'confirm' ? confirmRef : cancelRef
    const initialTarget = initialRef.current && !initialRef.current.disabled
      ? initialRef.current
      : dialog?.querySelector('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')
    initialTarget?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true')
      if (!focusable.length) {
        event.preventDefault()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [confirmDisabled, initialFocus, onCancel])

  return (
    <div
      className={`confirmation-dialog-backdrop${backdropClassName ? ` ${backdropClassName}` : ''}`}
      onMouseDown={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) onCancel()
      }}
    >
      <section
        ref={dialogRef}
        className={`confirmation-dialog${className ? ` ${className}` : ''}`}
        role={tone === 'danger' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="confirmation-dialog-title"
        aria-describedby={[
          'confirmation-dialog-description',
          confirmUnavailableMessage ? 'confirmation-dialog-confirm-unavailable' : '',
          additionalMessage ? 'confirmation-dialog-additional' : '',
          trustMessage ? 'confirmation-dialog-trust' : '',
        ].filter(Boolean).join(' ')}
      >
        {closeLabel && <button className="confirmation-dialog-close" type="button" aria-label={closeLabel} onClick={onCancel}>×</button>}
        {!hideIcon && <span className={`confirmation-dialog-icon is-${tone}`} aria-hidden="true">{tone === 'danger' ? '!' : '?'}</span>}
        <h2 id="confirmation-dialog-title">{title}</h2>
        <p id="confirmation-dialog-description">{description}</p>
        {recommendation && <p className="confirmation-dialog-recommendation"><span>Recommended</span><strong>{recommendation}</strong></p>}
        {additionalMessage && <p id="confirmation-dialog-additional" className="confirmation-dialog-additional">{additionalMessage}</p>}
        {confirmUnavailableMessage && <p id="confirmation-dialog-confirm-unavailable" className="confirmation-dialog-confirm-unavailable" role="status">{confirmUnavailableMessage}</p>}
        {trustMessage && <p id="confirmation-dialog-trust" className="confirmation-dialog-trust">{trustMessage}</p>}
        <div className="confirmation-dialog-actions">
          {cancelLabel && <button ref={cancelRef} className="confirmation-dialog-cancel" type="button" onClick={onCancel}>{cancelLabel}</button>}
          <button ref={confirmRef} className={`confirmation-dialog-confirm is-${tone}`} type="button" disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</button>
          {secondaryLabel && <button className="confirmation-dialog-secondary" type="button" disabled={secondaryDisabled} onClick={onSecondary}>{secondaryLabel}</button>}
        </div>
      </section>
    </div>
  )
}
