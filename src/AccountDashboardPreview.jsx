import { useState } from 'react'
import BrandLogo from './BrandLogo'
import './AccountDashboardPreview.css'

const sections = [
  { id: 'overview', label: 'Account overview', icon: '⌂' },
  { id: 'orders', label: 'My Orders', icon: '▤', count: '2' },
  { id: 'profile', label: 'Profile', icon: '◉' },
  { id: 'wishlist', label: 'Wishlist', icon: '♡', count: '3' },
  { id: 'addresses', label: 'Saved Addresses', icon: '⌖' },
  { id: 'notifications', label: 'Notifications', icon: '♧', count: '2' },
  { id: 'settings', label: 'Account Settings', icon: '⚙' },
]

const products = [
  { name: 'Sculpted Ceramic Vase', detail: 'Sandstone · Home accents', price: '₹1,499', color: 'sand', initials: '01' },
  { name: 'Everyday Leather Tote', detail: 'Chestnut · Accessories', price: '₹2,850', color: 'leather', initials: '02' },
  { name: 'Linen Table Runner', detail: 'Natural flax · Dining', price: '₹899', color: 'linen', initials: '03' },
]

function Arrow({ className = '' }) {
  return <span className={`preview-arrow ${className}`} aria-hidden="true">↗</span>
}

function SectionHeading({ eyebrow, title, description, action }) {
  return (
    <div className="preview-section-heading">
      <div>
        <p className="preview-eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        {description && <p className="preview-description">{description}</p>}
      </div>
      {action}
    </div>
  )
}

function ProductTile({ product }) {
  return (
    <article className="preview-product-card">
      <div className={`preview-product-art is-${product.color}`} aria-hidden="true">
        <span className="preview-product-shape" />
        <span className="preview-product-number">{product.initials}</span>
        <button className="preview-heart" type="button" aria-label={`Remove ${product.name} from wishlist`}>♥</button>
      </div>
      <div className="preview-product-copy">
        <div>
          <h3>{product.name}</h3>
          <p>{product.detail}</p>
        </div>
        <strong>{product.price}</strong>
      </div>
      <button className="preview-outline-button preview-product-action" type="button">View item <Arrow /></button>
    </article>
  )
}

function Overview({ setSection }) {
  return (
    <>
      <div className="preview-welcome">
        <div>
          <span className="preview-welcome-label">YOUR UVS PRIME ACCOUNT</span>
          <h2>Good afternoon, Aanya <span aria-hidden="true">✦</span></h2>
          <p>A considered home for the details that make shopping yours.</p>
        </div>
        <div className="preview-welcome-mark" aria-hidden="true">A</div>
      </div>

      <div className="preview-stat-grid">
        <button type="button" className="preview-stat-card" onClick={() => setSection('orders')}>
          <span className="preview-stat-icon is-blue">▤</span>
          <span className="preview-stat-copy"><small>Orders placed</small><strong>08</strong><em>View order history <Arrow /></em></span>
        </button>
        <button type="button" className="preview-stat-card" onClick={() => setSection('wishlist')}>
          <span className="preview-stat-icon is-gold">♡</span>
          <span className="preview-stat-copy"><small>Saved for later</small><strong>03</strong><em>Explore your wishlist <Arrow /></em></span>
        </button>
        <button type="button" className="preview-stat-card" onClick={() => setSection('addresses')}>
          <span className="preview-stat-icon is-green">⌖</span>
          <span className="preview-stat-copy"><small>Saved addresses</small><strong>02</strong><em>Manage addresses <Arrow /></em></span>
        </button>
      </div>

      <section className="preview-panel preview-recent-orders">
        <div className="preview-panel-heading">
          <div><p className="preview-eyebrow">THE LATEST</p><h3>Recent orders</h3></div>
          <button type="button" className="preview-text-button" onClick={() => setSection('orders')}>View all <Arrow /></button>
        </div>
        <OrderRow compact />
        <OrderRow compact second />
      </section>

      <section className="preview-spotlight">
        <span className="preview-spotlight-icon" aria-hidden="true">✳</span>
        <div><span className="preview-eyebrow">A LITTLE SOMETHING FOR YOU</span><h3>Your next favourite is out there.</h3><p>Browse a thoughtful edit of finds picked for everyday living.</p></div>
        <button type="button" className="preview-dark-button">Explore the edit <Arrow /></button>
      </section>
    </>
  )
}

function OrderRow({ compact = false, second = false }) {
  const order = second
    ? { id: '#UV-24118', date: '12 October 2026', status: 'Delivered', amount: '₹2,850', item: 'Everyday Leather Tote' }
    : { id: '#UV-24126', date: '22 October 2026', status: 'On its way', amount: '₹1,499', item: 'Sculpted Ceramic Vase' }
  return (
    <article className={`preview-order-row${compact ? ' is-compact' : ''}`}>
      <span className={`preview-order-thumb${second ? ' is-second' : ''}`} aria-hidden="true">{second ? '02' : '01'}</span>
      <div className="preview-order-main"><strong>{order.item}</strong><span>{order.id} <i /> {order.date}</span></div>
      <span className={`preview-order-status${second ? ' is-delivered' : ''}`}><i />{order.status}</span>
      <strong className="preview-order-amount">{order.amount}</strong>
      <button type="button" className="preview-icon-button" aria-label={`View order ${order.id}`}><Arrow /></button>
    </article>
  )
}

function Orders() {
  return (
    <>
      <SectionHeading eyebrow="YOUR PURCHASES" title="My Orders" description="A clear view of what you’ve ordered and where it’s headed." action={<button className="preview-outline-button" type="button">Need help?</button>} />
      <section className="preview-panel preview-orders-panel">
        <div className="preview-filter-row"><span>All orders <b>2</b></span><button type="button">Past 12 months <span aria-hidden="true">⌄</span></button></div>
        <OrderRow />
        <div className="preview-order-detail-line"><span>Order placed · 22 October 2026</span><span>Payment · Paid</span><button type="button" className="preview-text-button">Track package <Arrow /></button></div>
        <OrderRow second />
        <div className="preview-order-detail-line"><span>Order placed · 12 October 2026</span><span>Payment · Paid</span><button type="button" className="preview-text-button">View details <Arrow /></button></div>
      </section>
    </>
  )
}

function Profile() {
  return (
    <>
      <SectionHeading eyebrow="PERSONAL DETAILS" title="Profile" description="Your information, just as you like it." />
      <section className="preview-panel preview-form-panel">
        <div className="preview-profile-card">
          <div className="preview-profile-avatar">A</div>
          <div><strong>Aanya Mehta</strong><span>Member since March 2024</span></div>
          <span className="preview-member-badge">PRIME MEMBER</span>
        </div>
        <div className="preview-form-grid">
          <label>Full name<input value="Aanya Mehta" readOnly /></label>
          <label>Email address<input value="aanya.mehta@example.com" readOnly /></label>
          <label>Phone number<input value="+91 98765 43210" readOnly /></label>
          <label>Birthday <span className="preview-optional">OPTIONAL</span><input value="18 June 1994" readOnly /></label>
        </div>
        <div className="preview-form-footer"><p>Details shown are fictional sample data.</p><button className="preview-dark-button" type="button">Edit profile <Arrow /></button></div>
      </section>
    </>
  )
}

function Wishlist() {
  return (
    <>
      <SectionHeading eyebrow="SAVED FINDS" title="Your wishlist" description="A few lovely things you’ve saved for later." action={<span className="preview-count-pill">03 saved items</span>} />
      <div className="preview-products-grid">{products.map((product) => <ProductTile key={product.name} product={product} />)}</div>
    </>
  )
}

function Addresses() {
  return (
    <>
      <SectionHeading eyebrow="DELIVERY DETAILS" title="Saved addresses" description="Your favourite places, ready for a quicker checkout." action={<button className="preview-dark-button" type="button"><span aria-hidden="true">＋</span> Add address</button>} />
      <div className="preview-address-grid">
        <article className="preview-address-card is-default">
          <div className="preview-address-card-top"><span className="preview-address-icon">⌂</span><span className="preview-default-badge">DEFAULT</span></div>
          <strong>Aanya Mehta</strong>
          <p>Flat 402, Gulmohar Heights<br />12 Linking Road, Bandra West<br />Mumbai, Maharashtra 400050</p>
          <span className="preview-address-phone">+91 98765 43210</span>
          <div className="preview-card-actions"><button type="button">Edit address</button><button type="button">Remove</button></div>
        </article>
        <article className="preview-address-card">
          <div className="preview-address-card-top"><span className="preview-address-icon is-office">▥</span><button type="button" className="preview-set-default">Set as default</button></div>
          <strong>Aanya Mehta</strong>
          <p>Studio 8B, The Mill<br />Lower Parel, Mumbai<br />Maharashtra 400013</p>
          <span className="preview-address-phone">+91 98765 43210</span>
          <div className="preview-card-actions"><button type="button">Edit address</button><button type="button">Remove</button></div>
        </article>
      </div>
    </>
  )
}

function Notifications() {
  const items = [
    { title: 'Your order is on its way', description: 'Order #UV-24126 is moving through our delivery network.', time: '2 hours ago', kind: 'shipping', unread: true },
    { title: 'A little update on your order', description: 'Your payment for order #UV-24126 has been received.', time: 'Yesterday', kind: 'payment', unread: true },
    { title: 'Delivered with care', description: 'Order #UV-24118 was delivered to your saved address.', time: '12 Oct', kind: 'delivered', unread: false },
  ]
  return (
    <>
      <SectionHeading eyebrow="STAY IN THE KNOW" title="Notifications" description="The useful little updates, all in one place." action={<button type="button" className="preview-text-button">Mark all as read</button>} />
      <section className="preview-panel preview-notifications">
        <div className="preview-notification-settings"><span className="preview-notification-bell">♧</span><div><strong>Order updates</strong><p>Important updates about your deliveries and payments.</p></div><span className="preview-toggle is-on" aria-label="Order updates enabled"><i /></span></div>
        {items.map((item) => (
          <article className={`preview-notification${item.unread ? ' is-unread' : ''}`} key={item.title}>
            <span className={`preview-notification-icon is-${item.kind}`} aria-hidden="true">{item.kind === 'payment' ? '₹' : item.kind === 'delivered' ? '✓' : '↗'}</span>
            <div className="preview-notification-copy"><div><strong>{item.title}</strong>{item.unread && <i className="preview-unread-dot" />}</div><p>{item.description}</p><time>{item.time}</time></div>
            <button type="button" className="preview-icon-button" aria-label={`Open notification: ${item.title}`}><Arrow /></button>
          </article>
        ))}
      </section>
    </>
  )
}

function Settings() {
  return (
    <>
      <SectionHeading eyebrow="YOUR PREFERENCES" title="Account settings" description="A few simple ways to keep your account feeling right." />
      <section className="preview-panel preview-settings">
        <div className="preview-settings-group"><div><h3>Sign-in & security</h3><p>Keep your account secure and up to date.</p></div>
          <button type="button" className="preview-setting-row"><span><strong>Password</strong><small>Last updated 4 months ago</small></span><span className="preview-setting-action">Change password <Arrow /></span></button>
          <button type="button" className="preview-setting-row"><span><strong>Two-step verification</strong><small>Add an extra layer of account security.</small></span><span className="preview-setting-action">Set up <Arrow /></span></button>
        </div>
        <div className="preview-settings-group"><div><h3>Shopping preferences</h3><p>Tailor the way UVS Prime keeps in touch.</p></div>
          <div className="preview-setting-row"><span><strong>Email updates</strong><small>New arrivals, thoughtful edits, and occasional offers.</small></span><span className="preview-toggle is-on" aria-label="Email updates enabled"><i /></span></div>
          <div className="preview-setting-row"><span><strong>Order notifications</strong><small>Essential updates about your orders.</small></span><span className="preview-toggle is-on" aria-label="Order notifications enabled"><i /></span></div>
        </div>
        <div className="preview-settings-footer"><span>Sample interface only. No settings are saved.</span><button type="button" className="preview-signout">Sign out <Arrow /></button></div>
      </section>
    </>
  )
}

export default function AccountDashboardPreview() {
  const [activeSection, setActiveSection] = useState('overview')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const currentSection = sections.find((section) => section.id === activeSection) || sections[0]

  function selectSection(sectionId) {
    setActiveSection(sectionId)
    setMobileNavOpen(false)
  }

  function renderSection() {
    switch (activeSection) {
      case 'orders': return <Orders />
      case 'profile': return <Profile />
      case 'wishlist': return <Wishlist />
      case 'addresses': return <Addresses />
      case 'notifications': return <Notifications />
      case 'settings': return <Settings />
      default: return <Overview setSection={selectSection} />
    }
  }

  return (
    <main className="account-preview">
      <div className="preview-demo-banner">
        <span><i aria-hidden="true" />DESIGN PREVIEW</span>
        <p>Fictional sample data · Nothing here is connected to a real account</p>
      </div>
      <header className="preview-site-header">
        <a className="preview-brand" href="#preview" aria-label="UVS Prime">
          <BrandLogo variant="header" storeName="UVS Prime" />
        </a>
        <nav className="preview-store-nav" aria-label="Store navigation">
          <a href="#preview">New & featured</a><a href="#preview">Home</a><a href="#preview">Lifestyle</a><a href="#preview">About us</a>
        </nav>
        <div className="preview-header-actions">
          <button type="button" className="preview-header-icon" aria-label="Search">⌕</button>
          <button type="button" className="preview-header-icon" aria-label="Shopping bag">♧<span className="preview-bag-count">2</span></button>
          <span className="preview-header-avatar">A</span>
        </div>
      </header>

      <div className="preview-page-wrap">
        <div className="preview-breadcrumb"><span>Home</span><i>/</i><span>My account</span></div>
        <div className="preview-page-intro">
          <div><p className="preview-eyebrow">YOUR UVS PRIME</p><h1>Your account<span>.</span></h1><p>Good things, all in one place.</p></div>
          <span className="preview-member-chip"><span>✦</span> PRIME MEMBER</span>
        </div>

        <button
          className="preview-mobile-section-toggle"
          type="button"
          aria-expanded={mobileNavOpen}
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <span><i>{currentSection.icon}</i>{currentSection.label}</span><span aria-hidden="true">{mobileNavOpen ? '⌃' : '⌄'}</span>
        </button>

        <div className="preview-dashboard-layout">
          <aside className={`preview-sidebar${mobileNavOpen ? ' is-open' : ''}`} aria-label="Account sections">
            <div className="preview-sidebar-profile"><span className="preview-profile-avatar">A</span><span><strong>Aanya Mehta</strong><small>Prime member</small></span></div>
            <p className="preview-sidebar-label">MY ACCOUNT</p>
            <nav className="preview-account-nav">
              {sections.map((section) => (
                <button
                  type="button"
                  key={section.id}
                  className={activeSection === section.id ? 'is-active' : ''}
                  aria-current={activeSection === section.id ? 'page' : undefined}
                  onClick={() => selectSection(section.id)}
                >
                  <i aria-hidden="true">{section.icon}</i><span>{section.label}</span>{section.count && <small>{section.count}</small>}
                </button>
              ))}
            </nav>
            <div className="preview-sidebar-help"><span>Need a hand?</span><p>We’re here to help with anything you need.</p><button type="button">Contact our team <Arrow /></button></div>
            <button type="button" className="preview-sidebar-signout">↗ <span>Sign out</span></button>
          </aside>

          <section className={`preview-main-panel preview-panel--${activeSection}`} aria-live="polite">
            {renderSection()}
          </section>
        </div>
        <p className="preview-footnote">Preview environment · All customer details are fictional</p>
      </div>
    </main>
  )
}
