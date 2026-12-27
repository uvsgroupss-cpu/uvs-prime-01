import { useState } from 'react'
import BrandLogo from './BrandLogo'
import './CheckoutFlowPreview.css'

const screens = [
  { id: 'cart', label: 'Cart' },
  { id: 'checkout', label: 'Checkout' },
  { id: 'processing', label: 'Payment processing' },
  { id: 'confirmation', label: 'Confirmation' },
  { id: 'details', label: 'Order details' },
]

const items = [
  { id: 'vase', name: 'Sculpted Ceramic Vase', description: 'Sandstone · Home accents', price: 2499, quantity: 1, style: 'vase', initials: '01' },
  { id: 'runner', name: 'Linen Table Runner', description: 'Natural flax · Dining', price: 1899, quantity: 1, style: 'linen', initials: '02' },
]

const orderNumber = 'UV-24136'
const address = {
  name: 'Aanya Mehta',
  lines: ['Flat 402, Gulmohar Heights', '12 Linking Road, Bandra West', 'Mumbai, Maharashtra 400050'],
  phone: '+91 98765 43210',
}

function formatPrice(amount) {
  return `₹${Number(amount).toLocaleString('en-IN')}`
}

function getPreviewTotals(deliveryMethod) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const discount = 300
  const shipping = deliveryMethod === 'express' ? 99 : 0
  const taxes = 196
  return { subtotal, discount, shipping, taxes, total: subtotal - discount + shipping + taxes }
}

function Arrow({ children = '↗' }) {
  return <span className="checkout-preview-arrow" aria-hidden="true">{children}</span>
}

function SectionTitle({ eyebrow, title, description, trailing }) {
  return (
    <div className="checkout-preview-section-title">
      <div>
        <p className="checkout-preview-eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {description && <p className="checkout-preview-description">{description}</p>}
      </div>
      {trailing}
    </div>
  )
}

function ProductArtwork({ style, initials, compact = false }) {
  return (
    <div className={`checkout-preview-art is-${style}${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <span className="checkout-preview-art-shape" />
      <span className="checkout-preview-art-number">{initials}</span>
    </div>
  )
}

function ItemRow({ item, detailed = false }) {
  return (
    <article className={`checkout-preview-item${detailed ? ' is-detailed' : ''}`}>
      <ProductArtwork style={item.style} initials={item.initials} compact={!detailed} />
      <div className="checkout-preview-item-copy">
        <strong>{item.name}</strong>
        <span>{item.description}</span>
        {detailed && <small>Quantity · {item.quantity}</small>}
      </div>
      <strong className="checkout-preview-item-price">{formatPrice(item.price * item.quantity)}</strong>
    </article>
  )
}

function SummaryCard({ deliveryMethod, paymentMethod, onContinue, isCart = false }) {
  const { subtotal, discount, shipping, taxes, total } = getPreviewTotals(deliveryMethod)

  return (
    <aside className="checkout-preview-summary">
      <div className="checkout-preview-summary-heading">
        <div><p className="checkout-preview-eyebrow">YOUR GOOD FINDS</p><h2>Order summary</h2></div>
        <span className="checkout-preview-summary-count">02</span>
      </div>
      <div className="checkout-preview-summary-items">
        {items.map((item) => <ItemRow key={item.id} item={item} />)}
      </div>
      <div className="checkout-preview-coupon">
        <span className="checkout-preview-coupon-icon" aria-hidden="true">%</span>
        <span><strong>WELCOME300</strong><small>Preview discount applied</small></span>
        <span className="checkout-preview-applied">APPLIED</span>
      </div>
      <div className="checkout-preview-total-lines">
        <div><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
        <div className="is-discount"><span>Discount · WELCOME300</span><strong>−{formatPrice(discount)}</strong></div>
        <div><span>Shipping</span><strong>{shipping ? formatPrice(shipping) : 'Complimentary'}</strong></div>
        <div><span>Taxes <small>Included</small></span><strong>{formatPrice(taxes)}</strong></div>
      </div>
      <div className="checkout-preview-grand-total"><span><strong>Total</strong><small>Inclusive of applicable taxes</small></span><strong>{formatPrice(total)}</strong></div>
      {paymentMethod && <p className="checkout-preview-payment-summary">{paymentMethod === 'online' ? 'Online payment' : 'Cash on delivery'} selected · preview only</p>}
      <button className="checkout-preview-primary-button checkout-preview-summary-cta" type="button" onClick={onContinue}>
        {isCart ? 'Continue to checkout' : 'Preview payment processing'} <Arrow />
      </button>
      <p className="checkout-preview-secure-note"><span aria-hidden="true">◇</span> Secure checkout preview · No payment is collected</p>
    </aside>
  )
}

function CartScreen({ onContinue, deliveryMethod, paymentMethod }) {
  return (
    <>
      <SectionTitle
        eyebrow="YOUR GOOD FINDS"
        title="Your shopping bag."
        description="A couple of lovely things, ready when you are."
        trailing={<span className="checkout-preview-item-count">2 items</span>}
      />
      <div className="checkout-preview-two-column">
        <section className="checkout-preview-card checkout-preview-cart-card" aria-label="Items in your bag">
          <div className="checkout-preview-card-heading"><div><h2>Items in your bag</h2><p>Thoughtful finds, selected just for you.</p></div><span>02 ITEMS</span></div>
          {items.map((item) => (
            <article className="checkout-preview-cart-item" key={item.id}>
              <ProductArtwork style={item.style} initials={item.initials} />
              <div className="checkout-preview-cart-copy">
                <span className="checkout-preview-product-category">UVS PRIME EDIT</span>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
                <div className="checkout-preview-cart-actions">
                  <span className="checkout-preview-quantity"><button type="button" aria-label={`Decrease ${item.name} quantity`} disabled>−</button><span>1</span><button type="button" aria-label={`Increase ${item.name} quantity`} disabled>+</button></span>
                  <button type="button" className="checkout-preview-muted-button" disabled>Remove</button>
                </div>
              </div>
              <strong className="checkout-preview-line-price">{formatPrice(item.price)}</strong>
            </article>
          ))}
          <p className="checkout-preview-demo-note"><span>i</span> This is a visual preview. Bag controls are intentionally inactive.</p>
        </section>
        <SummaryCard deliveryMethod={deliveryMethod} paymentMethod={paymentMethod} onContinue={onContinue} isCart />
      </div>
    </>
  )
}

function CheckoutScreen({ deliveryMethod, setDeliveryMethod, paymentMethod, setPaymentMethod, onContinue }) {
  return (
    <>
      <SectionTitle
        eyebrow="A FEW MORE DETAILS"
        title="Let’s get it to you."
        description="Your delivery and payment preferences, together in one place."
        trailing={<span className="checkout-preview-steps">01 <i /> 02 <i /> 03</span>}
      />
      <div className="checkout-preview-two-column checkout-preview-checkout-grid">
        <div className="checkout-preview-checkout-sections">
          <section className="checkout-preview-card checkout-preview-form-section">
            <span className="checkout-preview-section-number">01</span>
            <div className="checkout-preview-section-body">
              <div className="checkout-preview-inline-heading"><div><h2>Delivery address</h2><p>Your sample delivery destination</p></div><span className="checkout-preview-default-badge">DEFAULT</span></div>
              <div className="checkout-preview-address-preview">
                <span className="checkout-preview-address-icon" aria-hidden="true">⌂</span>
                <div><strong>{address.name}</strong><p>{address.lines.map((line) => <span key={line}>{line}</span>)}</p><small>{address.phone}</small></div>
                <button type="button" className="checkout-preview-link-button">Change</button>
              </div>
              <p className="checkout-preview-fictional-note">Fictional address for design preview only.</p>
            </div>
          </section>

          <section className="checkout-preview-card checkout-preview-form-section">
            <span className="checkout-preview-section-number">02</span>
            <div className="checkout-preview-section-body">
              <div className="checkout-preview-inline-heading"><div><h2>Delivery options</h2><p>Choose the pace that works for you.</p></div></div>
              <div className="checkout-preview-delivery-options">
                <label className={deliveryMethod === 'standard' ? 'is-selected' : ''}>
                  <input type="radio" name="preview-delivery" value="standard" checked={deliveryMethod === 'standard'} onChange={() => setDeliveryMethod('standard')} />
                  <span className="checkout-preview-radio" />
                  <span className="checkout-preview-option-copy"><strong>Standard delivery</strong><small>Arrives by 2 November · Complimentary</small></span>
                  <strong className="checkout-preview-option-price">Free</strong>
                </label>
                <label className={deliveryMethod === 'express' ? 'is-selected' : ''}>
                  <input type="radio" name="preview-delivery" value="express" checked={deliveryMethod === 'express'} onChange={() => setDeliveryMethod('express')} />
                  <span className="checkout-preview-radio" />
                  <span className="checkout-preview-option-copy"><strong>Express delivery</strong><small>Arrives by 30 October · Sample estimate</small></span>
                  <strong className="checkout-preview-option-price">₹99</strong>
                </label>
              </div>
            </div>
          </section>

          <section className="checkout-preview-card checkout-preview-form-section">
            <span className="checkout-preview-section-number">03</span>
            <div className="checkout-preview-section-body">
              <div className="checkout-preview-inline-heading"><div><h2>Payment method</h2><p>Choose how you’d like to pay.</p></div></div>
              <div className="checkout-preview-payment-options">
                <label className={paymentMethod === 'online' ? 'is-selected' : ''}>
                  <input type="radio" name="preview-payment" value="online" checked={paymentMethod === 'online'} onChange={() => setPaymentMethod('online')} />
                  <span className="checkout-preview-radio" />
                  <span className="checkout-preview-payment-icon is-online" aria-hidden="true">▣</span>
                  <span className="checkout-preview-option-copy"><strong>Online payment</strong><small>Cards, UPI and more · visual preview</small></span>
                  <span className="checkout-preview-payment-brands">UPI · CARD</span>
                </label>
                <label className={paymentMethod === 'cod' ? 'is-selected' : ''}>
                  <input type="radio" name="preview-payment" value="cod" checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')} />
                  <span className="checkout-preview-radio" />
                  <span className="checkout-preview-payment-icon is-cod" aria-hidden="true">₹</span>
                  <span className="checkout-preview-option-copy"><strong>Cash on delivery</strong><small>Pay when your order arrives</small></span>
                </label>
              </div>
              <p className="checkout-preview-demo-note"><span>i</span> Payment options are visual only and cannot initiate a transaction.</p>
            </div>
          </section>
        </div>
        <SummaryCard deliveryMethod={deliveryMethod} paymentMethod={paymentMethod} onContinue={onContinue} />
      </div>
    </>
  )
}

function ProcessingScreen({ deliveryMethod, paymentMethod, onContinue }) {
  const { total } = getPreviewTotals(deliveryMethod)
  return (
    <section className="checkout-preview-state-card">
      <div className="checkout-preview-processing-art" aria-hidden="true"><span className="checkout-preview-processing-ring" /><span className="checkout-preview-processing-center">₹</span></div>
      <p className="checkout-preview-eyebrow">PAYMENT · VISUAL PREVIEW</p>
      <h1>Processing your payment</h1>
      <p className="checkout-preview-state-description">A simulated processing state for reviewing the experience. No payment provider is loaded and no transaction is made.</p>
      <div className="checkout-preview-processing-status"><span className="checkout-preview-spinner" /> Waiting for confirmation <i>PREVIEW</i></div>
      <div className="checkout-preview-processing-amount"><span>Sample order total</span><strong>{formatPrice(total)}</strong></div>
      <p className="checkout-preview-state-footnote">{paymentMethod === 'online' ? 'Online payment' : 'Cash on delivery'} selected · sample only</p>
      <button className="checkout-preview-primary-button" type="button" onClick={onContinue}>Preview confirmation screen <Arrow /></button>
      <p className="checkout-preview-state-footnote">In the real flow, this state depends on the configured payment service.</p>
    </section>
  )
}

function ConfirmationScreen({ deliveryMethod, paymentMethod, onContinue, onCheckout }) {
  const { subtotal, discount, shipping, taxes, total } = getPreviewTotals(deliveryMethod)
  return (
    <>
      <section className="checkout-preview-confirmation-hero">
        <span className="checkout-preview-success-icon" aria-hidden="true">✓</span>
        <p className="checkout-preview-eyebrow">ORDER CONFIRMATION · SAMPLE</p>
        <h1>Your order is confirmed.</h1>
        <p>A little something lovely is on its way. This is a fictional order confirmation preview.</p>
        <div className="checkout-preview-confirmation-number"><span>ORDER NUMBER</span><strong>#{orderNumber}</strong><span>29 October 2026</span></div>
      </section>
      <div className="checkout-preview-two-column checkout-preview-confirmation-grid">
        <section className="checkout-preview-card checkout-preview-confirmation-items">
          <div className="checkout-preview-card-heading"><div><h2>In your order</h2><p>2 items · Sample order</p></div><span className="checkout-preview-order-status"><i /> CONFIRMED</span></div>
          {items.map((item) => <ItemRow key={item.id} item={item} detailed />)}
          <div className="checkout-preview-confirmation-address"><span className="checkout-preview-address-icon" aria-hidden="true">⌖</span><div><small>DELIVERING TO</small><strong>{address.name}</strong><p>{address.lines.join(', ')}</p></div></div>
        </section>
        <aside className="checkout-preview-confirmation-summary">
          <div className="checkout-preview-card-heading"><div><p className="checkout-preview-eyebrow">ALL TIED UP</p><h2>Order summary</h2></div></div>
          <div className="checkout-preview-total-lines">
            <div><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
            <div className="is-discount"><span>Discount · WELCOME300</span><strong>−{formatPrice(discount)}</strong></div>
            <div><span>Shipping</span><strong>{shipping ? formatPrice(shipping) : 'Complimentary'}</strong></div>
            <div><span>Taxes <small>Included</small></span><strong>{formatPrice(taxes)}</strong></div>
          </div>
          <div className="checkout-preview-grand-total"><span><strong>Order total</strong><small>{paymentMethod === 'online' ? 'Paid online' : 'Cash on delivery'} · sample</small></span><strong>{formatPrice(total)}</strong></div>
          <button type="button" className="checkout-preview-outline-button" onClick={onContinue}>View order details <Arrow /></button>
          <button type="button" className="checkout-preview-link-button checkout-preview-shopping-link" onClick={onCheckout}>Continue shopping <Arrow /></button>
        </aside>
      </div>
    </>
  )
}

function OrderDetailsScreen({ deliveryMethod, paymentMethod, onConfirmation, onCheckout }) {
  const { subtotal, discount, shipping, taxes, total } = getPreviewTotals(deliveryMethod)
  const events = [
    { title: 'Order placed', detail: '29 Oct · 10:42 AM', done: true },
    { title: 'Packed with care', detail: '29 Oct · 1:15 PM', done: true },
    { title: 'Handed to delivery partner', detail: '30 Oct · Estimated', done: false },
    { title: 'Out for delivery', detail: 'Delivery estimate · 2 Nov', done: false },
  ]
  return (
    <>
      <SectionTitle
        eyebrow="YOUR UVS PRIME ORDER"
        title="Order details."
        description={`A closer look at sample order #${orderNumber}.`}
        trailing={<span className="checkout-preview-order-status"><i /> CONFIRMED</span>}
      />
      <section className="checkout-preview-tracking-card">
        <div className="checkout-preview-tracking-heading"><div><p className="checkout-preview-eyebrow">ON ITS WAY TO YOU</p><h2>Expected by 2 November</h2><p>Sample tracking details · Delhivery</p></div><span className="checkout-preview-truck" aria-hidden="true">↗</span></div>
        <div className="checkout-preview-tracking-progress" aria-label="Sample shipment progress">
          {events.map((event) => <div className={`checkout-preview-tracking-event${event.done ? ' is-done' : ''}`} key={event.title}><span className="checkout-preview-tracking-dot">{event.done ? '✓' : ''}</span><div><strong>{event.title}</strong><small>{event.detail}</small></div></div>)}
        </div>
        <p className="checkout-preview-tracking-reference">SAMPLE TRACKING REFERENCE <strong>DLV-UVS-83641</strong></p>
      </section>

      <div className="checkout-preview-order-details-grid">
        <section className="checkout-preview-card checkout-preview-details-items">
          <div className="checkout-preview-card-heading"><div><h2>Items in this order</h2><p>Order #{orderNumber} · 29 October 2026</p></div><span className="checkout-preview-order-status"><i /> CONFIRMED</span></div>
          {items.map((item) => <ItemRow key={item.id} item={item} detailed />)}
          <div className="checkout-preview-details-address"><div><span className="checkout-preview-address-icon" aria-hidden="true">⌖</span><div><small>DELIVERING TO</small><strong>{address.name}</strong><p>{address.lines.join(', ')}</p><span>{address.phone}</span></div></div><button type="button" className="checkout-preview-link-button" onClick={onConfirmation}>Order confirmation <Arrow /></button></div>
        </section>
        <aside className="checkout-preview-card checkout-preview-details-aside">
          <div><p className="checkout-preview-eyebrow">PAYMENT SUMMARY</p><h2>{formatPrice(total)}</h2><span className="checkout-preview-payment-status">{paymentMethod === 'online' ? 'Paid online' : 'Cash on delivery'} · sample</span></div>
          <div className="checkout-preview-total-lines">
            <div><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
            <div className="is-discount"><span>Discount · WELCOME300</span><strong>−{formatPrice(discount)}</strong></div>
            <div><span>Shipping</span><strong>{shipping ? formatPrice(shipping) : 'Complimentary'}</strong></div>
            <div><span>Taxes <small>Included</small></span><strong>{formatPrice(taxes)}</strong></div>
          </div>
          <div className="checkout-preview-details-payment-method"><span>Payment method</span><strong>{paymentMethod === 'online' ? 'Online payment' : 'Cash on delivery'} · sample</strong></div>
          <button type="button" className="checkout-preview-outline-button" onClick={onCheckout}>Return to preview cart <Arrow /></button>
        </aside>
      </div>
    </>
  )
}

export default function CheckoutFlowPreview() {
  const [activeScreen, setActiveScreen] = useState('cart')
  const [deliveryMethod, setDeliveryMethod] = useState('standard')
  const [paymentMethod, setPaymentMethod] = useState('online')
  const activeScreenInfo = screens.find((screen) => screen.id === activeScreen) || screens[0]

  function renderScreen() {
    switch (activeScreen) {
      case 'checkout':
        return <CheckoutScreen deliveryMethod={deliveryMethod} setDeliveryMethod={setDeliveryMethod} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} onContinue={() => setActiveScreen('processing')} />
      case 'processing':
        return <ProcessingScreen deliveryMethod={deliveryMethod} paymentMethod={paymentMethod} onContinue={() => setActiveScreen('confirmation')} />
      case 'confirmation':
        return <ConfirmationScreen deliveryMethod={deliveryMethod} paymentMethod={paymentMethod} onContinue={() => setActiveScreen('details')} onCheckout={() => setActiveScreen('cart')} />
      case 'details':
        return <OrderDetailsScreen deliveryMethod={deliveryMethod} paymentMethod={paymentMethod} onConfirmation={() => setActiveScreen('confirmation')} onCheckout={() => setActiveScreen('cart')} />
      default:
        return <CartScreen deliveryMethod={deliveryMethod} paymentMethod={paymentMethod} onContinue={() => setActiveScreen('checkout')} />
    }
  }

  return (
    <main className="checkout-flow-preview">
      <div className="checkout-preview-safety-banner">
        <span><i aria-hidden="true" /> CHECKOUT DESIGN PREVIEW</span>
        <p>Fictional products, address and order · No purchase or payment is possible here</p>
      </div>

      <header className="checkout-preview-store-header">
        <a className="checkout-preview-brand" href="#preview" aria-label="UVS Prime">
          <BrandLogo variant="header" storeName="UVS Prime" />
        </a>
        <nav className="checkout-preview-header-steps" aria-label="Checkout screens">
          <span className={['cart', 'checkout'].includes(activeScreen) ? 'is-current' : ''}>01 <i /> Bag</span>
          <span className={['checkout', 'processing'].includes(activeScreen) ? 'is-current' : ''}>02 <i /> Checkout</span>
          <span className={['confirmation', 'details'].includes(activeScreen) ? 'is-current' : ''}>03 <i /> Complete</span>
        </nav>
        <span className="checkout-preview-secure-label"><span aria-hidden="true">◇</span> SECURE CHECKOUT</span>
      </header>

      <div className="checkout-preview-page">
        <div className="checkout-preview-breadcrumb"><span>Home</span><i>/</i><button type="button" onClick={() => setActiveScreen('cart')}>Your bag</button><i>/</i><span>{activeScreenInfo.label}</span></div>

        <nav className="checkout-preview-screen-nav" aria-label="Preview screens">
          {screens.map((screen, index) => (
            <button type="button" key={screen.id} className={activeScreen === screen.id ? 'is-active' : ''} aria-current={activeScreen === screen.id ? 'step' : undefined} onClick={() => setActiveScreen(screen.id)}>
              <span>{String(index + 1).padStart(2, '0')}</span>{screen.label}
            </button>
          ))}
        </nav>

        <div className="checkout-preview-preview-note"><span>PREVIEW MODE</span> Use the screen selector to explore the whole checkout flow. All buttons are non-transactional.</div>
        <section className={`checkout-preview-screen checkout-preview-screen--${activeScreen}`} aria-live="polite">
          {renderScreen()}
        </section>
        <p className="checkout-preview-page-footnote">UVS Prime · Checkout flow concept · Fictional sample content</p>
      </div>
    </main>
  )
}
