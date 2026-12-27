import { useEffect, useRef, useState } from 'react'
import { getAdminSettings, getAdminSiteContent, updateAdminSettings, updateAdminSiteContent } from './api/admin.api'
import { useBrand } from './brand-context-value'
import { useMediaStorageStatus } from './useMediaStorageStatus'
import BrandLogo from './BrandLogo'
import './AdminSettings.css'
import { DEFAULT_SITE_CONTENT, isLocalSitePath } from '../shared/site-content'

const MAX_LOGO_SIZE = 10 * 1024 * 1024
const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']

function formatPolicyAmount(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value)
}

const DEFAULT_SHIPPING = {
  standardFee: '',
  expressFee: '',
  codFee: '',
  freeThreshold: '',
}

function newContentEntryId(prefix) {
  return globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function AdminSettings({ onNavigate, focusSiteContent = false }) {
  const { brand, updateBrand, uploadBrandLogo } = useBrand()
  const mediaReadiness = useMediaStorageStatus()
  const logoInput = useRef(null)
  const siteContentCard = useRef(null)
  const [shipping, setShipping] = useState(DEFAULT_SHIPPING)
  const [freeShippingThresholds, setFreeShippingThresholds] = useState([])
  const [checkout, setCheckout] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [logoStatus, setLogoStatus] = useState('idle')
  const [logoError, setLogoError] = useState('')
  const [logoNotice, setLogoNotice] = useState('')
  const [siteContent, setSiteContent] = useState(DEFAULT_SITE_CONTENT)
  const [siteContentStatus, setSiteContentStatus] = useState('loading')
  const [siteContentError, setSiteContentError] = useState('')
  const [siteContentNotice, setSiteContentNotice] = useState('')
  const [siteContentRetryKey, setSiteContentRetryKey] = useState(0)
  const [activePolicy, setActivePolicy] = useState('shipping')

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    getAdminSiteContent({ signal: controller.signal })
      .then((content) => {
        if (!active) return
        setSiteContent(content)
        setSiteContentStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setSiteContentError(requestError.message)
        setSiteContentStatus('error')
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [siteContentRetryKey])

  useEffect(() => {
    if (focusSiteContent && status === 'ready') {
      siteContentCard.current?.scrollIntoView({ block: 'start' })
    }
  }, [focusSiteContent, status])

  function updateSiteFooter(event) {
    const { name, value } = event.target
    setSiteContent((current) => ({ ...current, footer: { ...current.footer, [name]: value } }))
    setSiteContentNotice('')
  }

  function updatePolicy(event) {
    const { name, value } = event.target
    setSiteContent((current) => ({
      ...current,
      policies: { ...current.policies, [activePolicy]: { ...current.policies[activePolicy], [name]: value } },
    }))
    setSiteContentNotice('')
  }

  function updateFaq(index, field, value) {
    setSiteContent((current) => ({
      ...current,
      policies: {
        ...current.policies,
        faqs: {
          ...current.policies.faqs,
          items: current.policies.faqs.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item),
        },
      },
    }))
    setSiteContentNotice('')
  }

  function updateFooterLink(section, index, field, value) {
    setSiteContent((current) => ({
      ...current,
      footer: {
        ...current.footer,
        [section]: current.footer[section].map((link, itemIndex) => itemIndex === index ? { ...link, [field]: value } : link),
      },
    }))
    setSiteContentNotice('')
  }

  function moveContentEntry(section, index, direction) {
    setSiteContent((current) => {
      const entries = section === 'faqs' ? current.policies.faqs.items : current.footer[section]
      const nextIndex = index + direction
      if (nextIndex < 0 || nextIndex >= entries.length) return current
      const reordered = [...entries]
      ;[reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]]
      if (section === 'faqs') {
        return { ...current, policies: { ...current.policies, faqs: { ...current.policies.faqs, items: reordered } } }
      }
      return { ...current, footer: { ...current.footer, [section]: reordered } }
    })
    setSiteContentNotice('')
  }

  function validateSiteContent() {
    const links = [...siteContent.footer.quickLinks, ...siteContent.footer.supportLinks]
    if (links.some((link) => !link.label.trim() || !isLocalSitePath(link.href))) {
      return 'Each footer link needs a label and a local UVS Prime route.'
    }
    if (siteContent.policies.faqs.items.some((item) => !item.question.trim() || !item.answer.trim())) {
      return 'Complete both the question and answer for each FAQ, or remove the empty entry.'
    }
    return ''
  }

  async function saveSiteContent(part) {
    const validationError = validateSiteContent()
    if (validationError) {
      setSiteContentError(validationError)
      setSiteContentNotice('')
      return
    }
    setSiteContentStatus('saving')
    setSiteContentError('')
    setSiteContentNotice('')
    try {
      const saved = await updateAdminSiteContent(siteContent)
      setSiteContent(saved)
      setSiteContentStatus('ready')
      setSiteContentNotice(part === 'footer' ? 'Footer content saved.' : 'Policy page saved.')
    } catch (requestError) {
      setSiteContentStatus('ready')
      setSiteContentError(requestError.message)
    }
  }

  useEffect(() => {
    let active = true
    getAdminSettings()
      .then((settings) => {
        if (!active) return
        setShipping({
          standardFee: settings.shipping.standardFee === null ? '' : String(settings.shipping.standardFee),
          expressFee: settings.shipping.expressFee === null ? '' : String(settings.shipping.expressFee),
          codFee: settings.shipping.codFee === null ? '' : String(settings.shipping.codFee),
          freeThreshold: settings.shipping.freeThreshold === null ? '' : String(settings.shipping.freeThreshold),
        })
        setFreeShippingThresholds(settings.freeShippingThresholds || [])
        setCheckout(settings.checkout)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [])

  function updateShipping(event) {
    const { name, value } = event.target
    setShipping((current) => ({ ...current, [name]: value }))
    setNotice('')
  }

  async function saveShipping(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    setNotice('')
    try {
      const settings = await updateAdminSettings({
        shipping: {
          standardFee: Number(shipping.standardFee),
          expressFee: Number(shipping.expressFee),
          codFee: Number(shipping.codFee),
          freeThreshold: shipping.freeThreshold === '' ? null : Number(shipping.freeThreshold),
        },
      })
      setShipping({
        standardFee: settings.shipping.standardFee === null ? '' : String(settings.shipping.standardFee),
        expressFee: settings.shipping.expressFee === null ? '' : String(settings.shipping.expressFee),
        codFee: settings.shipping.codFee === null ? '' : String(settings.shipping.codFee),
        freeThreshold: settings.shipping.freeThreshold === null ? '' : String(settings.shipping.freeThreshold),
      })
      setFreeShippingThresholds(settings.freeShippingThresholds || [])
      setCheckout(settings.checkout)
      setStatus('ready')
      setNotice('Delivery fees, the platform free-shipping minimum, and the COD fee were saved.')
    } catch (requestError) {
      setStatus('ready')
      setError(requestError.message)
    }
  }

  async function handleLogoSelection(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setLogoError('')
    setLogoNotice('')
    if (!LOGO_TYPES.includes(file.type)) {
      setLogoError('Choose a JPEG, PNG, WebP, or AVIF image.')
      return
    }
    if (file.size > MAX_LOGO_SIZE) {
      setLogoError('The logo must be 10 MB or smaller.')
      return
    }

    setLogoStatus('uploading')
    try {
      await uploadBrandLogo(file)
      setLogoNotice('Logo uploaded and saved. It is now used across the storefront and Admin workspace.')
    } catch (uploadError) {
      setLogoError(uploadError.message)
    } finally {
      setLogoStatus('idle')
    }
  }

  async function removeLogo() {
    setLogoError('')
    setLogoNotice('')
    setLogoStatus('uploading')
    try {
      await updateBrand({ logoUrl: null })
      setLogoNotice('Custom logo removed. The original UVS Prime logo is now in use.')
    } catch (updateError) {
      setLogoError(updateError.message)
    } finally {
      setLogoStatus('idle')
    }
  }

  if (status === 'loading') return <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading settings…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Settings couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => window.location.reload()}>Reload</button></div>

  return (
    <section className="admin-settings">
      {error && <div className="admin-settings-feedback is-error" role="alert">{error}</div>}
      {notice && <div className="admin-settings-feedback is-success" role="status">{notice}</div>}

      <article className="admin-settings-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">STORE IDENTITY</p><h2>Store logo</h2><p>Upload a logo used in the storefront header and footer and the Admin workspace.</p></div>
          <span className="admin-settings-source">Database-backed</span>
        </header>
        {logoError && <div className="admin-settings-feedback is-error" role="alert">{logoError}</div>}
        {logoNotice && <div className="admin-settings-feedback is-success" role="status">{logoNotice}</div>}
        {mediaReadiness.status === 'unavailable' && <div className="admin-settings-feedback is-error" role="alert">Durable media storage is unavailable. New logo uploads are disabled; the current logo remains in use.</div>}
        {mediaReadiness.status === 'error' && <div className="admin-settings-feedback is-error" role="alert">Media storage status could not be checked. Logo uploads are disabled; the current logo remains in use.</div>}
        <div className="admin-branding-logo-row">
          <div className="admin-branding-preview" aria-label="Current store logo preview">
            <BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName} variant="header" />
          </div>
          <div className="admin-branding-logo-actions">
            <input
              ref={logoInput}
              className="admin-branding-file-input"
              type="file"
              accept={LOGO_TYPES.join(',')}
              aria-label="Choose store logo image"
              aria-hidden="true"
              tabIndex={-1}
              onChange={handleLogoSelection}
              disabled={!mediaReadiness.uploadAvailable || logoStatus === 'uploading'}
            />
            <div className="admin-settings-actions">
              <button type="button" className="admin-product-button admin-product-button-primary" onClick={() => logoInput.current?.click()} disabled={!mediaReadiness.uploadAvailable || logoStatus === 'uploading'}>
                {logoStatus === 'uploading' ? 'Uploading…' : 'Upload logo'}
              </button>
              {brand.logoUrl && <button type="button" className="admin-product-button admin-product-button-muted is-danger" onClick={removeLogo} disabled={logoStatus === 'uploading'}>Remove logo</button>}
            </div>
            <p className="admin-settings-helper">JPEG, PNG, WebP, or AVIF · maximum 10 MB. The server verifies the image format before storing it.</p>
          </div>
        </div>
      </article>

      <article ref={siteContentCard} id="admin-site-content" className="admin-settings-card admin-site-content-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">STOREFRONT CONTENT</p><h2>Footer &amp; Policy Pages</h2><p>Edit the contact details and policy text shown to storefront customers.</p></div>
          <span className="admin-settings-source">Database</span>
        </header>
        {siteContentStatus === 'loading' && <p role="status">Loading storefront content…</p>}
        <section className="admin-site-content-section">
          <h3>Footer</h3>
          <div className="admin-site-content-fields">
            <label><span>About Heading</span><input name="aboutTitle" maxLength="100" value={siteContent.footer.aboutTitle} onChange={updateSiteFooter} /></label>
            <label><span>About Us Text</span><textarea name="aboutText" rows="4" maxLength="4000" value={siteContent.footer.aboutText} onChange={updateSiteFooter} /></label>
            <label><span>Tagline</span><input name="tagline" maxLength="200" value={siteContent.footer.tagline} onChange={updateSiteFooter} /></label>
            <label><span>Quick Links Heading</span><input name="quickLinksTitle" maxLength="100" value={siteContent.footer.quickLinksTitle} onChange={updateSiteFooter} /></label>
            <label><span>Customer Support Heading</span><input name="supportLinksTitle" maxLength="100" value={siteContent.footer.supportLinksTitle} onChange={updateSiteFooter} /></label>
            <label><span>Contact Heading</span><input name="contactTitle" maxLength="100" value={siteContent.footer.contactTitle} onChange={updateSiteFooter} /></label>
            <label><span>Address Line 1</span><input name="addressLine1" maxLength="300" value={siteContent.footer.addressLine1} onChange={updateSiteFooter} /></label>
            <label><span>Address Line 2</span><input name="addressLine2" maxLength="300" value={siteContent.footer.addressLine2} onChange={updateSiteFooter} /></label>
            <label><span>Email</span><input name="email" type="email" maxLength="254" value={siteContent.footer.email} onChange={updateSiteFooter} /></label>
            <label><span>WhatsApp</span><input name="whatsapp" maxLength="40" value={siteContent.footer.whatsapp} onChange={updateSiteFooter} /></label>
          </div>
          {[
            ['quickLinks', 'Quick Links'],
            ['supportLinks', 'Customer Support Links'],
          ].map(([section, title]) => <div className="admin-site-link-editor" key={section}>
            <h4>{title}</h4>
            {siteContent.footer[section].length === 0 && <p className="admin-settings-helper">No links added.</p>}
            {siteContent.footer[section].map((link, index) => <div className="admin-site-link-row" key={link.id}>
              <label><span>Link label</span><input maxLength="100" value={link.label} onChange={(event) => updateFooterLink(section, index, 'label', event.target.value)} /></label>
              <label><span>Local destination</span><input maxLength="500" value={link.href} onChange={(event) => updateFooterLink(section, index, 'href', event.target.value)} aria-describedby={`footer-link-help-${section}-${index}`} /><small id={`footer-link-help-${section}-${index}`}>Use a UVS Prime route, such as /products or /privacy.</small></label>
              <div className="admin-site-entry-actions">
                <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => moveContentEntry(section, index, -1)} disabled={index === 0} aria-label={`Move ${link.label || 'link'} up`}>Move up</button>
                <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => moveContentEntry(section, index, 1)} disabled={index === siteContent.footer[section].length - 1} aria-label={`Move ${link.label || 'link'} down`}>Move down</button>
                <button type="button" className="admin-product-button admin-product-button-muted is-danger" onClick={() => {
                  setSiteContent((current) => ({ ...current, footer: { ...current.footer, [section]: current.footer[section].filter((_, itemIndex) => itemIndex !== index) } }))
                  setSiteContentNotice('')
                }}>Remove</button>
              </div>
            </div>)}
            <button type="button" className="admin-product-button admin-product-button-muted admin-site-add-entry" disabled={siteContent.footer[section].length >= 20} onClick={() => {
              setSiteContent((current) => ({ ...current, footer: { ...current.footer, [section]: [...current.footer[section], { id: newContentEntryId('footer-link'), label: '', href: '' }] } }))
              setSiteContentNotice('')
            }}>Add {section === 'quickLinks' ? 'quick link' : 'support link'}</button>
          </div>)}
          <div className="admin-settings-actions"><button type="button" className="admin-product-button admin-product-button-primary" disabled={siteContentStatus !== 'ready'} onClick={() => saveSiteContent('footer')}>{siteContentStatus === 'saving' ? 'Saving…' : 'Save Footer'}</button></div>
        </section>
        <section className="admin-site-content-section">
          <h3>Policy Pages</h3>
          <label className="admin-site-policy-select"><span>Page</span><select value={activePolicy} onChange={(event) => setActivePolicy(event.target.value)}>{[['shipping', 'Shipping Policy'], ['returns', 'Return & Refund Policy'], ['privacy', 'Privacy Policy'], ['terms', 'Terms & Conditions'], ['faqs', 'FAQ'], ['about', 'About Us'], ['contact', 'Contact Us']].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <div className="admin-site-content-fields is-policy">
            <label><span>Page Title</span><input name="title" maxLength="160" value={siteContent.policies[activePolicy].title} onChange={updatePolicy} /></label>
            {activePolicy !== 'faqs' && <label><span>Policy Content</span><textarea name="content" rows="9" maxLength="12000" value={siteContent.policies[activePolicy].content} onChange={updatePolicy} /></label>}
          </div>
          {activePolicy === 'faqs' && <div className="admin-site-faq-editor">
            <h4>FAQ entries</h4>
            {siteContent.policies.faqs.items.length === 0 && <p className="admin-settings-helper">No FAQs added yet. Add a question and answer to show entries on the customer FAQ page.</p>}
            {siteContent.policies.faqs.items.map((item, index) => <div className="admin-site-faq-row" key={item.id}>
              <div className="admin-site-faq-fields">
                <label><span>Question</span><input maxLength="500" value={item.question} onChange={(event) => updateFaq(index, 'question', event.target.value)} /></label>
                <label><span>Answer</span><textarea rows="4" maxLength="4000" value={item.answer} onChange={(event) => updateFaq(index, 'answer', event.target.value)} /></label>
              </div>
              <div className="admin-site-entry-actions">
                <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => moveContentEntry('faqs', index, -1)} disabled={index === 0} aria-label={`Move FAQ ${index + 1} up`}>Move up</button>
                <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => moveContentEntry('faqs', index, 1)} disabled={index === siteContent.policies.faqs.items.length - 1} aria-label={`Move FAQ ${index + 1} down`}>Move down</button>
                <button type="button" className="admin-product-button admin-product-button-muted is-danger" onClick={() => {
                  setSiteContent((current) => ({ ...current, policies: { ...current.policies, faqs: { ...current.policies.faqs, items: current.policies.faqs.items.filter((_, itemIndex) => itemIndex !== index) } } }))
                  setSiteContentNotice('')
                }}>Remove</button>
              </div>
            </div>)}
            <button type="button" className="admin-product-button admin-product-button-muted admin-site-add-entry" disabled={siteContent.policies.faqs.items.length >= 50} onClick={() => {
              setSiteContent((current) => ({ ...current, policies: { ...current.policies, faqs: { ...current.policies.faqs, items: [...current.policies.faqs.items, { id: newContentEntryId('faq'), question: '', answer: '' }] } } }))
              setSiteContentNotice('')
            }}>Add FAQ</button>
          </div>}
          <div className="admin-settings-actions"><button type="button" className="admin-product-button admin-product-button-primary" disabled={siteContentStatus !== 'ready'} onClick={() => saveSiteContent('policy')}>{siteContentStatus === 'saving' ? 'Saving…' : 'Save Policy Page'}</button></div>
        </section>
        {siteContentError && (
          <div className="admin-site-content-feedback is-error" role="alert">
            {siteContentStatus === 'error'
              ? `Existing site content couldn’t be loaded. Saving is disabled to prevent replacing it with defaults. ${siteContentError}`
              : siteContentError}
            {siteContentStatus === 'error' && <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => {
              setSiteContentStatus('loading')
              setSiteContentError('')
              setSiteContentRetryKey((current) => current + 1)
            }}>Retry loading site content</button>}
          </div>
        )}
        {siteContentNotice && <p className="admin-site-content-feedback" role="status">{siteContentNotice}</p>}
      </article>

      <article className="admin-settings-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">ACCOUNT SECURITY</p><h2>Admin account & security</h2><p>Manage your administrator name, login email, and password.</p></div>
          <button type="button" className="admin-product-button admin-product-button-primary" onClick={() => onNavigate('/admin/settings/account')}>Manage admin account</button>
        </header>
      </article>

      <article className="admin-settings-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">DELIVERY & FEES</p><h2>Shipping configuration</h2><p>These database-backed values are platform defaults. Active regional and vendor policies can override them.</p></div>
          <span className="admin-settings-source">Database</span>
        </header>
        <div className="admin-settings-readonly">
          <div><dt>Active regional thresholds</dt><dd>{freeShippingThresholds.length
            ? freeShippingThresholds.map((rule) => `${rule.regionCode === 'TN' ? 'Tamil Nadu' : rule.regionCode === 'IN:*' ? 'Rest of India' : rule.regionCode}: ${rule.threshold === null ? 'No free-shipping threshold' : formatPolicyAmount(rule.threshold)}`).join(' · ')
            : 'Unavailable'}</dd></div>
        </div>
        {(shipping.standardFee === '' || shipping.expressFee === '' || shipping.codFee === '') && <p className="admin-settings-feedback is-error" role="alert">Enter explicit standard, express, and COD fees. Checkout will keep each unavailable until its required fee is configured.</p>}
        <form onSubmit={saveShipping}>
          <div className="admin-settings-fields">
            <label><span>Standard delivery fee (INR)</span><input name="standardFee" type="number" required min="0" max="99999999.99" step="0.01" value={shipping.standardFee} onChange={updateShipping} /></label>
            <label><span>Express delivery fee (INR)</span><input name="expressFee" type="number" required min="0" max="99999999.99" step="0.01" value={shipping.expressFee} onChange={updateShipping} /></label>
            <label><span>Cash on delivery fee (INR)</span><input name="codFee" type="number" required min="0" max="99999999.99" step="0.01" value={shipping.codFee} onChange={updateShipping} /><small>Applied only when COD is enabled. Enter 0 only when the approved policy has no additional COD fee.</small></label>
            <label><span>Default free-shipping minimum (INR)</span><input name="freeThreshold" type="number" min="0" max="99999999.99" step="0.01" value={shipping.freeThreshold} onChange={updateShipping} placeholder="No default threshold" /><small>Leave blank to disable the platform default. An active regional or vendor threshold takes precedence.</small></label>
          </div>
          <div className="admin-settings-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : 'Save shipping settings'}</button></div>
        </form>
      </article>

      <article className="admin-settings-card">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">CURRENT ENVIRONMENT</p><h2>Checkout & integrations</h2><p>These operational values are controlled by server environment configuration and are shown read-only.</p></div>
          <span className="admin-settings-source is-readonly">Read-only</span>
        </header>
        <dl className="admin-settings-readonly">
          <div><dt>Payment mode</dt><dd>{checkout.onlinePaymentMode}</dd></div>
          <div><dt>Online payment available</dt><dd>{checkout.onlinePaymentAvailable ? 'Yes' : 'No'}</dd></div>
          <div><dt>Cash on delivery</dt><dd>{checkout.codAvailable ? 'Available' : 'Unavailable'}</dd></div>
          <div><dt>Shipping provider mode</dt><dd>{checkout.shippingProviderMode}</dd></div>
          <div><dt>Shipping serviceability</dt><dd>{checkout.shippingServiceabilityAvailable ? 'Available' : 'Unavailable'}</dd></div>
        </dl>
        <p className="admin-settings-helper">Provider credentials and secret environment values are not exposed or editable here. No tax-rate or store-profile settings exist in the current application configuration.</p>
      </article>
    </section>
  )
}

export default AdminSettings
