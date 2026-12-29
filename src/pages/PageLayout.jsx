import '../Pages.css'
import '../PremiumStorefront.css'

export function PageLink({ to, navigate, className, children, ...props }) {
  return <a href={to} className={className} onClick={(event) => {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      navigate(to)
    }
  }} {...props}>{children}</a>
}

export function PageHeading({ eyebrow, title, description, children }) {
  return (
    <div className="page-heading">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
      {children}
    </div>
  )
}

export function EmptyState({ icon = '♡', title, description, action, to = '/products', navigate, onClick }) {
  return (
    <div className="page-empty">
      <span>{icon}</span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action && (onClick
        ? <button className="button button-primary" type="button" onClick={onClick}>{action}</button>
        : <PageLink className="button button-primary" to={to} navigate={navigate}>{action}</PageLink>)}
    </div>
  )
}
