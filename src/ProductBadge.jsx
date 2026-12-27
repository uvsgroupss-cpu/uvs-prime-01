import './App.css'

export default function ProductBadge({ badge, badgeClass, badgeEnabled = true, className = '' }) {
  if (!badgeEnabled || !badge) return null
  const classNames = ['product-badge', badgeClass, className].filter(Boolean).join(' ')
  return <span className={classNames}>{badge}</span>
}
