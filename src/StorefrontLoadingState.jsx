export default function StorefrontLoadingState({ children = 'Loading…', compact = false }) {
  return (
    <div className={`storefront-loading-state${compact ? ' is-compact' : ''}`} role="status" aria-live="polite" aria-busy="true">
      <span className="storefront-loading-spinner" aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}
