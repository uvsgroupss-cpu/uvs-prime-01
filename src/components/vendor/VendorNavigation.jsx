import './VendorNavigation.css'

const LINKS = [
  { href: '/vendor/dashboard', label: 'Dashboard' },
  { href: '/vendor/products', label: 'Products' },
  { href: '/vendor/inventory', label: 'Inventory' },
  { href: '/vendor/orders', label: 'Orders' },
  { href: '/vendor/shipping', label: 'Shipping' },
  { href: '/vendor/finance', label: 'Earnings' },
  { href: '/vendor/reports', label: 'Reports' },
  { href: '/vendor/profile', label: 'Store profile' },
]

export default function VendorNavigation({ route, navigate }) {
  return (
    <nav className="vendor-primary-nav" aria-label="Vendor workspace">
      <ul>
        {LINKS.map(({ href, label }) => {
          const active = href === '/vendor/orders'
            ? route === href || route.startsWith(`${href}/`)
            : route === href
          return (
            <li key={href}>
              <a
                href={href}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  navigate(href)
                }}
              >
                {label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
