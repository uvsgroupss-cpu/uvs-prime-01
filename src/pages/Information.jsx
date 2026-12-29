import { useState } from 'react'
import { DEFAULT_SITE_CONTENT, SITE_CONTENT_POLICY_ROUTES } from '../../shared/site-content'
import BrandLogo from '../BrandLogo'
import { PageLink } from './PageLayout'

export function InfoPage({ route, navigate, siteContent = DEFAULT_SITE_CONTENT, brand = {} }) {
  const policyKey = SITE_CONTENT_POLICY_ROUTES[route]
  const policy = siteContent.policies[policyKey]
  if (policyKey === 'faqs') {
    return <FaqPage policy={policy} navigate={navigate} />
  }
  const content = policy.content.split(/\n{2,}/).filter(Boolean)
  if (policyKey === 'about') {
    const tagline = siteContent.footer.tagline
    const additionalContent = content.slice(1)
    const hasTagline = additionalContent.includes(tagline)
    return <main className="page-shell info-page about-page" data-content-type={policyKey}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
      <header className="about-hero">
        <div className="about-hero-copy">
          <span className="eyebrow">ABOUT UVS PRIME</span>
          <h1>{policy.title}</h1>
          {content[0] && <p className="about-intro">{content[0]}</p>}
        </div>
        <div className="about-brand-panel">
          <BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName || 'UVS Prime'} variant="auth" />
        </div>
      </header>
      {additionalContent.length > 0 && <div className="about-content">
        {additionalContent.map((paragraph, index) => paragraph === tagline
          ? <section className="about-tagline" key={`${index}-${paragraph.slice(0, 24)}`}><span className="eyebrow">THE UVS PRIME TAGLINE</span><p>{paragraph}</p></section>
          : <section className="about-content-section" key={`${index}-${paragraph.slice(0, 24)}`}><p>{paragraph}</p></section>)}
      </div>}
      {!hasTagline && tagline && <div className="about-tagline about-standalone-tagline">
        <span className="eyebrow">THE UVS PRIME TAGLINE</span>
        <p>{tagline}</p>
      </div>}
      <nav className="about-actions" aria-label="About UVS Prime actions">
        <PageLink className="button button-primary" to="/products" navigate={navigate}>Shop now</PageLink>
        <PageLink className="button button-outline" to="/contact" navigate={navigate}>Contact support</PageLink>
      </nav>
    </main>
  }
  if (policyKey === 'shipping') {
    const additionalContent = content.slice(1)
    return <main className="page-shell info-page shipping-page" data-content-type={policyKey}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
      <header className="shipping-hero">
        <span className="eyebrow">UVS PRIME · DELIVERY</span>
        <h1>{policy.title}</h1>
        {content[0] && <p>{content[0]}</p>}
      </header>
      {additionalContent.length > 0 && <section className="shipping-policy-content" aria-labelledby="shipping-policy-details">
        <h2 id="shipping-policy-details">Shipping information</h2>
        {additionalContent.map((paragraph, index) => <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>)}
      </section>}
      <nav className="shipping-guidance" aria-labelledby="shipping-guidance-heading">
        <span className="eyebrow">CUSTOMER GUIDANCE</span>
        <h2 id="shipping-guidance-heading">Related information</h2>
        <PageLink to="/account?section=Orders" navigate={navigate}><span>Orders &amp; order details</span><span aria-hidden="true">→</span></PageLink>
        <PageLink to="/returns" navigate={navigate}><span>Returns &amp; refunds</span><span aria-hidden="true">→</span></PageLink>
        <PageLink to="/contact" navigate={navigate}><span>Contact support</span><span aria-hidden="true">→</span></PageLink>
        <PageLink to="/faqs" navigate={navigate}><span>Frequently asked questions</span><span aria-hidden="true">→</span></PageLink>
      </nav>
    </main>
  }
  if (policyKey === 'returns') {
    const additionalContent = content.slice(1)
    return <main className="page-shell info-page returns-page" data-content-type={policyKey}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
      <header className="returns-hero">
        <span className="eyebrow">UVS PRIME · CUSTOMER CARE</span>
        <h1>{policy.title}</h1>
        {content[0] && <p>{content[0]}</p>}
      </header>
      {additionalContent.length > 0 && <section className="returns-policy-content" aria-labelledby="returns-policy-details">
        <h2 id="returns-policy-details">Policy information</h2>
        {additionalContent.map((paragraph, index) => <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>)}
      </section>}
      <nav className="returns-guidance" aria-labelledby="returns-guidance-heading">
        <span className="eyebrow">CUSTOMER GUIDANCE</span>
        <h2 id="returns-guidance-heading">Related information</h2>
        <PageLink to="/account?section=Orders" navigate={navigate}><span>Orders &amp; order details</span><span aria-hidden="true">→</span></PageLink>
        <PageLink to="/shipping" navigate={navigate}><span>Shipping Policy</span><span aria-hidden="true">→</span></PageLink>
        <PageLink to="/faqs" navigate={navigate}><span>Frequently asked questions</span><span aria-hidden="true">→</span></PageLink>
        <PageLink to="/contact" navigate={navigate}><span>Contact support</span><span aria-hidden="true">→</span></PageLink>
      </nav>
    </main>
  }
  if (policyKey === 'terms') {
    return <main className="page-shell info-page terms-page" data-content-type={policyKey}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
      <header className="terms-hero">
        <span className="eyebrow">UVS PRIME · TERMS</span>
        <h1>{policy.title}</h1>
      </header>
      <div className="terms-content">
        <section aria-labelledby="terms-information-heading">
          <h2 id="terms-information-heading">Terms information</h2>
          {content.map((paragraph, index) => <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>)}
        </section>
      </div>
      <nav className="terms-related" aria-label="Related pages">
        <h2>Related information</h2>
        <div className="terms-related-links">
          <PageLink to="/shipping" navigate={navigate}>Shipping Policy</PageLink>
          <PageLink to="/returns" navigate={navigate}>Return &amp; Refund Policy</PageLink>
          <PageLink to="/privacy" navigate={navigate}>Privacy Policy</PageLink>
          <PageLink to="/faqs" navigate={navigate}>FAQ</PageLink>
        </div>
      </nav>
      <nav className="terms-actions" aria-label="Terms page actions">
        <PageLink className="button button-primary" to="/products" navigate={navigate}>Continue shopping</PageLink>
        <PageLink className="button button-outline" to="/contact" navigate={navigate}>Contact support</PageLink>
      </nav>
    </main>
  }
  if (policyKey === 'privacy') {
    return <main className="page-shell info-page privacy-policy-page" data-content-type={policyKey}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
      <div className="info-hero privacy-policy-hero">
        <span className="eyebrow">UVS PRIME · POLICY</span>
        <h1>{policy.title}</h1>
        <p>Review the current policy information below.</p>
      </div>
      <div className="info-content privacy-policy-content">
        <section aria-labelledby="privacy-policy-information">
          <h2 id="privacy-policy-information">Policy information</h2>
          {content.map((paragraph, index) => <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>)}
        </section>
      </div>
      <nav className="privacy-policy-actions" aria-label="Privacy policy links">
        <PageLink className="button button-primary" to="/products" navigate={navigate}>Continue shopping</PageLink>
        <PageLink className="button button-outline" to="/contact" navigate={navigate}>Contact support</PageLink>
      </nav>
    </main>
  }
  if (policyKey === 'contact') {
    const detailLines = content.slice(1).join('\n').split('\n').map((line) => line.trim()).filter(Boolean)
    const details = { address: [], email: '', whatsapp: '', additional: [] }
    let activeDetail = ''
    detailLines.forEach((line) => {
      const label = line.match(/^(address|email|whatsapp)\s*:\s*(.*)$/i)
      if (label) {
        activeDetail = label[1].toLowerCase()
        if (label[2]) {
          if (activeDetail === 'address') details.address.push(label[2])
          else details[activeDetail] = label[2]
        }
      } else if (activeDetail === 'address') {
        details.address.push(line)
      } else if (activeDetail === 'email' && !details.email) {
        details.email = line
      } else if (activeDetail === 'whatsapp' && !details.whatsapp) {
        details.whatsapp = line
      } else {
        details.additional.push(line)
      }
    })
    const footer = siteContent.footer
    const address = details.address.length ? details.address : [footer.addressLine1, footer.addressLine2].filter(Boolean)
    const email = details.email || footer.email
    const whatsapp = details.whatsapp || footer.whatsapp
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')
    const whatsappDigits = String(whatsapp || '').replace(/\D/g, '')
    const validWhatsapp = whatsappDigits.length >= 8
    return <main className="page-shell info-page contact-page" data-content-type={policyKey}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
      <header className="contact-hero">
        <span className="eyebrow">UVS PRIME · SUPPORT</span>
        <h1>{policy.title}</h1>
        {content[0] && <p>{content[0]}</p>}
      </header>
      <div className="contact-layout">
        <section className="contact-details" aria-labelledby="contact-details-heading">
          <div className="contact-section-heading">
            <span className="eyebrow">GET IN TOUCH</span>
            <h2 id="contact-details-heading">How can we help?</h2>
          </div>
          {address.length > 0 && <div className="contact-detail-card">
            <span className="contact-detail-icon" aria-hidden="true">⌖</span>
            <div><h3>Address</h3><address>{address.map((line, index) => <span key={`${index}-${line}`}>{line}</span>)}</address></div>
          </div>}
          {email && <div className="contact-detail-card">
            <span className="contact-detail-icon" aria-hidden="true">@</span>
            <div><h3>Email</h3>{validEmail
              ? <a href={`mailto:${email}`}>{email}</a>
              : <p>{email}</p>}</div>
          </div>}
          {whatsapp && <div className="contact-detail-card">
            <span className="contact-detail-icon" aria-hidden="true">↗</span>
            <div><h3>WhatsApp</h3>{validWhatsapp
              ? <a href={`https://wa.me/${whatsappDigits}`} target="_blank" rel="noreferrer">{whatsapp}</a>
              : <p>{whatsapp}</p>}</div>
          </div>}
          {details.additional.length > 0 && <div className="contact-additional-details">
            {details.additional.map((line, index) => <p key={`${index}-${line.slice(0, 24)}`}>{line}</p>)}
          </div>}
        </section>
        <nav className="contact-guidance" aria-labelledby="contact-guidance-heading">
          <span className="eyebrow">CUSTOMER SUPPORT</span>
          <h2 id="contact-guidance-heading">Find the right information</h2>
          <PageLink to="/account?section=Orders" navigate={navigate}><span>Orders &amp; account</span><span aria-hidden="true">→</span></PageLink>
          <PageLink to="/shipping" navigate={navigate}><span>Shipping information</span><span aria-hidden="true">→</span></PageLink>
          <PageLink to="/returns" navigate={navigate}><span>Returns &amp; refunds</span><span aria-hidden="true">→</span></PageLink>
          <PageLink to="/faqs" navigate={navigate}><span>Frequently asked questions</span><span aria-hidden="true">→</span></PageLink>
        </nav>
      </div>
    </main>
  }
  return <main className="page-shell info-page" data-content-type={policyKey}>
    <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
    <div className="info-hero"><span className="eyebrow">UVS PRIME</span><h1>{policy.title}</h1></div>
    <div className={`info-content info-content-${policyKey}`}>
      {content.map((paragraph, index) => {
        return <section className={policyKey === 'contact' && index > 0 ? 'info-contact-detail' : ''} key={`${index}-${paragraph.slice(0, 24)}`}>
          <p>{paragraph}</p>
        </section>
      })}
    </div>
    <div className="info-contact">Still have a question? <PageLink to="/contact" navigate={navigate}>Talk to us →</PageLink></div>
  </main>
}

function getFaqCategory(item) {
  const categories = [
    { label: 'Orders', pattern: /\b(order|track|tracking|shipment)\b/i },
    { label: 'Returns & refunds', pattern: /\b(return|replacement|refund|cancel(?:lation)?)\b/i },
    { label: 'Payments', pattern: /\b(payment|pay|paid|transaction)\b/i },
    { label: 'Delivery', pattern: /\b(delivery|shipping|ship|courier)\b/i },
    { label: 'Account', pattern: /\b(account|sign in|log ?in|password|profile)\b/i },
    { label: 'Products & shopping', pattern: /\b(product|catalogue|catalog|browse|stock|availability)\b/i },
    { label: 'Support', pattern: /\b(contact|support|help|email|whatsapp)\b/i },
  ]
  const question = String(item.question || '')
  return categories.find(({ pattern }) => pattern.test(question))?.label
    || categories.find(({ pattern }) => pattern.test(`${question} ${item.answer || ''}`))?.label
    || 'Other'
}

function FaqPage({ policy, navigate }) {
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState('All questions')
  const items = Array.isArray(policy.items) ? policy.items : []
  const categories = [...new Set(items.map(getFaqCategory))]
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const filteredItems = items.filter((item) => {
    const matchesCategory = activeCategory === 'All questions' || getFaqCategory(item) === activeCategory
    const searchableText = `${item.question || ''} ${item.answer || ''}`.toLocaleLowerCase()
    return matchesCategory && (!normalizedSearch || searchableText.includes(normalizedSearch))
  })

  return <main className="page-shell info-page faq-page" data-content-type="faqs">
    <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>{policy.title}</span></div>
    <header className="faq-hero">
      <span className="eyebrow">UVS PRIME · HELP</span>
      <h1>{policy.title}</h1>
      <p>Find answers to your questions. Search or choose a topic below, and contact our team if you need more help.</p>
    </header>
    <section className="faq-browser" aria-label="Browse frequently asked questions">
      <div className="faq-search">
        <span className="faq-search-icon" aria-hidden="true">⌕</span>
        <label className="faq-search-label" htmlFor="faq-search-input">Search questions and answers</label>
        <input
          id="faq-search-input"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search questions or answers"
          autoComplete="off"
        />
        {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search">×</button>}
      </div>
      {categories.length > 0 && <div className="faq-category-row">
        <span className="faq-category-label">Browse by topic</span>
        <nav className="faq-categories" aria-label="FAQ topics">
          <button type="button" className={activeCategory === 'All questions' ? 'is-active' : ''} aria-pressed={activeCategory === 'All questions'} onClick={() => setActiveCategory('All questions')}>All questions</button>
          {categories.map((category) => <button
            type="button"
            className={activeCategory === category ? 'is-active' : ''}
            aria-pressed={activeCategory === category}
            key={category}
            onClick={() => setActiveCategory(category)}
          >{category}</button>)}
        </nav>
      </div>}
      <div className="info-content info-content-faqs faq-results" aria-live="polite">
        {filteredItems.length
          ? filteredItems.map((item) => item.answer
            ? <details className="info-faq-item" key={item.id}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
            : <section className="info-faq-item info-faq-legacy" key={item.id}><p>{item.question}</p></section>)
          : <div className="faq-empty-state">
            <span className="faq-empty-mark" aria-hidden="true">?</span>
            <h2>{items.length ? 'No matching questions' : 'No questions are available yet'}</h2>
            <p>{items.length ? 'Try another search or choose a different topic.' : 'Contact our support team if you need help.'}</p>
            {items.length > 0 && <button type="button" onClick={() => { setSearch(''); setActiveCategory('All questions') }}>Clear filters</button>}
          </div>}
      </div>
    </section>
    <div className="info-contact faq-contact">Still have a question? <PageLink to="/contact" navigate={navigate}>Contact support →</PageLink></div>
  </main>
}
