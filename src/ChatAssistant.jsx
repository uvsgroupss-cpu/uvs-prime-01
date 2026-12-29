import { useEffect, useRef, useState } from 'react'
import { API_BASE_URL } from './api/client'

const welcomeMessage = 'Hi! I can help with UVS Prime shipping, returns, and products.'

function updateLastAssistantMessage(setMessages, content) {
  setMessages((current) => current.map((message, index) => (
    index === current.length - 1 ? { ...message, content } : message
  )))
}

function parseChatFrame(frame, onContent) {
  const data = frame.split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .join('\n')
  if (!data) return

  const event = JSON.parse(data)
  if (event.error) throw new Error(event.error)
  if (typeof event.content === 'string') onContent(event.content)
}

export default function ChatAssistant({ open, onClose }) {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const messageEndRef = useRef(null)
  const textareaRef = useRef(null)

  useEffect(() => {
    if (open) messageEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, loading, open])

  async function sendMessage(event) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || loading) return

    const requestMessages = [
      ...messages.filter((message) => message.role === 'user'),
      { role: 'user', content },
    ].slice(-10)
    setMessages([
      ...messages,
      { role: 'user', content },
      { role: 'assistant', content: '' },
    ].slice(-20))
    setDraft('')
    setLoading(true)

    try {
      const response = await fetch(`${API_BASE_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: requestMessages }),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        throw new Error(payload?.error?.message || 'The assistant could not respond. Please try again.')
      }
      if (!response.body) throw new Error('The assistant response stream is unavailable. Please try again.')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let answer = ''
      const appendContent = (chunk) => {
        answer += chunk
        updateLastAssistantMessage(setMessages, answer)
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const frames = buffer.split(/\r?\n\r?\n/)
        buffer = frames.pop() || ''
        frames.forEach((frame) => parseChatFrame(frame, appendContent))
      }
      buffer += decoder.decode()
      if (buffer.trim()) parseChatFrame(buffer, appendContent)
      if (!answer.trim()) throw new Error('No answer was received. Please try again.')
    } catch (error) {
      updateLastAssistantMessage(
        setMessages,
        error instanceof Error ? error.message : 'The assistant could not respond. Please try again.',
      )
    } finally {
      setLoading(false)
      textareaRef.current?.focus()
    }
  }

  const displayedMessages = messages.length
    ? messages
    : [{ role: 'assistant', content: welcomeMessage }]

  return (
    <section
      id="storefront-chat-panel"
      className="storefront-chat-panel"
      role="dialog"
      aria-modal="false"
      aria-hidden={!open}
      aria-labelledby="storefront-chat-title"
      hidden={!open}
    >
      <header className="storefront-chat-header">
        <div className="storefront-chat-avatar" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z" /><path d="M8 8h8M8 11.5h5" /></svg>
        </div>
        <div className="storefront-chat-heading">
          <h2 id="storefront-chat-title">UVS Prime Assistant</h2>
          <p>Shipping, returns & product help</p>
        </div>
        <button className="storefront-chat-close" type="button" onClick={onClose} aria-label="Close chat">×</button>
      </header>

      <div className="storefront-chat-messages" role="log" aria-live="polite" aria-relevant="additions text">
        {displayedMessages.map((message, index) => (
          <div className={`storefront-chat-message is-${message.role}`} key={`${message.role}-${index}`}>
            {message.content
              ? <p>{message.content}</p>
              : <span className="storefront-chat-typing" role="status">Thinking…</span>}
          </div>
        ))}
        <div ref={messageEndRef} />
      </div>

      <form className="storefront-chat-form" onSubmit={sendMessage}>
        <textarea
          ref={textareaRef}
          rows={1}
          maxLength={1200}
          value={draft}
          placeholder="Ask about our store…"
          aria-label="Message the UVS Prime assistant"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          disabled={loading}
        />
        <button type="submit" disabled={loading || !draft.trim()} aria-label="Send message">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 4 16 8-16 8 3-8zM7 12h13" /></svg>
        </button>
      </form>
      <p className="storefront-chat-disclaimer">Messages are processed by OpenAI. Don’t share personal or payment details.</p>
    </section>
  )
}
