import { useCallback, useRef, useState } from 'react'
import ConfirmationDialog from './ConfirmationDialog'

export default function useConfirmation() {
  const [options, setOptions] = useState(null)
  const resolveRef = useRef(null)

  const settle = useCallback((confirmed) => {
    const resolve = resolveRef.current
    resolveRef.current = null
    setOptions(null)
    resolve?.(confirmed)
  }, [])
  const onConfirm = useCallback(() => settle(true), [settle])
  const onCancel = useCallback(() => settle(false), [settle])
  const requestConfirmation = useCallback((nextOptions) => new Promise((resolve) => {
    resolveRef.current?.(false)
    resolveRef.current = resolve
    setOptions(nextOptions)
  }), [])

  return {
    requestConfirmation,
    confirmationDialog: options
      ? <ConfirmationDialog {...options} onConfirm={onConfirm} onCancel={onCancel} />
      : null,
  }
}
