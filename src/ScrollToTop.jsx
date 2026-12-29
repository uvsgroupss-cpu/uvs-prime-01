import './ScrollToTop.css'

export default function ScrollToTop({ visible }) {
  return (
    <button
      className={`scroll-to-top${visible ? ' is-visible' : ''}`}
      type="button"
      aria-label="Scroll to top"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 19V5m-7 7 7-7 7 7" />
      </svg>
    </button>
  )
}
