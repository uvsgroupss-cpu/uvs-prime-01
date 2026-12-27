import { lazy, Suspense, useRef, useState } from 'react'
import './ChatAssistant.css'

const ChatAssistant = lazy(() => import('./ChatAssistant'))

export default function ChatAssistantWidget() {
  const [open, setOpen] = useState(false)
  const [hasOpened, setHasOpened] = useState(false)
  const launcherRef = useRef(null)

  function openAssistant() {
    setHasOpened(true)
    setOpen(true)
  }

  function closeAssistant() {
    setOpen(false)
    launcherRef.current?.focus()
  }

  return (
    <div className="storefront-chat">
      {hasOpened && (
        <Suspense fallback={null}>
          <ChatAssistant open={open} onClose={closeAssistant} />
        </Suspense>
      )}
      <button
        ref={launcherRef}
        className={`storefront-chat-launcher${open ? ' is-open' : ''}`}
        type="button"
        aria-label={open ? 'Close UVS Prime assistant' : 'Open UVS Prime assistant'}
        aria-expanded={open}
        aria-controls={open ? 'storefront-chat-panel' : undefined}
        onClick={() => open ? closeAssistant() : openAssistant()}
      >
        {open
          ? <span aria-hidden="true">×</span>
          : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z" /><path d="M8 8h8M8 11.5h5" /></svg>}
      </button>
    </div>
  )
}
