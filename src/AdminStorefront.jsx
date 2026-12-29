import { useEffect, useState } from 'react'
import { getAdminStorefront, saveAdminHeroSlide, updateAdminHeroSlide } from './api/admin.api'
import './AdminStorefront.css'

const EMPTY_SLIDE = {
  eyebrow: '',
  title: '',
  description: '',
  image: '',
  alt: '',
  note: '',
  subnote: '',
  ctaLabel: '',
  ctaHref: '#products',
  isActive: true,
  sortOrder: 0,
}

function slideFormValues(slide) {
  return {
    eyebrow: slide.eyebrow,
    title: slide.title,
    description: slide.description,
    image: slide.image,
    alt: slide.alt,
    note: slide.note,
    subnote: slide.subnote,
    ctaLabel: slide.ctaLabel,
    ctaHref: slide.ctaHref,
    isActive: slide.isActive,
    sortOrder: slide.sortOrder,
  }
}

function HeroPreview({ slide }) {
  const [unavailable, setUnavailable] = useState(false)
  return (
    <div className="admin-storefront-preview">
      {!unavailable && slide.image
        ? <img src={slide.image} alt={slide.alt || `${slide.eyebrow || 'Hero slide'} preview`} loading="lazy" decoding="async" onError={() => setUnavailable(true)} />
        : <div className="admin-storefront-preview-empty"><span aria-hidden="true">◇</span><small>Image preview unavailable</small></div>}
    </div>
  )
}

function AdminStorefront({ onNavigate }) {
  const [slides, setSlides] = useState([])
  const [form, setForm] = useState(EMPTY_SLIDE)
  const [editingId, setEditingId] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [status, setStatus] = useState('loading')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    getAdminStorefront()
      .then((result) => {
        if (!active) return
        setSlides(result.heroSlides)
        setStatus('ready')
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [reload])

  function startNew() {
    setEditingId('')
    setForm({ ...EMPTY_SLIDE, sortOrder: slides.length })
    setFormOpen(true)
    setError('')
    setNotice('')
  }

  function startEdit(slide) {
    setEditingId(slide.id)
    setFormOpen(true)
    setForm(slideFormValues(slide))
    setError('')
    setNotice('')
  }

  function updateForm(event) {
    const { name, value, checked, type } = event.target
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : name === 'sortOrder' ? Number(value) : value }))
    setError('')
    setNotice('')
  }

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved = await saveAdminHeroSlide(editingId, form)
      setSlides((current) => {
        const next = editingId
          ? current.map((slide) => slide.id === saved.id ? saved : slide)
          : [...current, saved]
        return next.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
      })
      setNotice(editingId ? 'Hero slide updated.' : 'Hero slide added.')
      setEditingId(saved.id)
      setForm(slideFormValues(saved))
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(slide) {
    setError('')
    setNotice('')
    try {
      const updated = await updateAdminHeroSlide(slide.id, { isActive: !slide.isActive })
      setSlides((current) => current.map((item) => item.id === updated.id ? updated : item))
      setNotice(updated.isActive ? 'Hero slide activated.' : 'Hero slide deactivated.')
      if (editingId === updated.id) setForm((current) => ({ ...current, isActive: updated.isActive }))
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  if (status === 'loading') return <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading storefront content…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Storefront content couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setReload((value) => value + 1) }}>Try again</button></div>

  return (
    <section className="admin-storefront">
      {error && <div className="admin-storefront-feedback is-error" role="alert">{error}</div>}
      {notice && <div className="admin-storefront-feedback is-success" role="status">{notice}</div>}

      <article className="admin-storefront-info">
        <div><p className="admin-eyebrow">EXISTING STOREFRONT CONTROLS</p><h2>Other homepage sections</h2><p>Product collections and category visibility already use existing product flags and category settings. Manage them in their current sections.</p></div>
        <div className="admin-storefront-links">
          <button type="button" onClick={() => onNavigate('/admin/products')}>Products & featured collections</button>
          <button type="button" onClick={() => onNavigate('/admin/categories')}>Categories & ordering</button>
          <button type="button" onClick={() => onNavigate('/admin/media')}>Product media</button>
        </div>
      </article>

      <div className="admin-storefront-heading">
        <div><p className="admin-eyebrow">HOMEPAGE HERO</p><h2>Featured slides</h2><p>Active slides appear in sort order. A maximum of 12 slides is supported.</p></div>
        <button type="button" className="admin-product-button admin-product-button-primary" onClick={startNew} disabled={slides.length >= 12}>＋ Add slide</button>
      </div>

      {!slides.length && <div className="admin-product-feedback is-empty"><span aria-hidden="true">◇</span><strong>No hero slides yet</strong><p>The storefront uses its built-in fallback until an active slide is available.</p></div>}
      {slides.length > 0 && (
        <div className="admin-storefront-list">
          {slides.map((slide) => (
            <article className={`admin-storefront-slide${slide.isActive ? '' : ' is-inactive'}`} key={slide.id}>
              <HeroPreview slide={slide} />
              <div className="admin-storefront-slide-copy">
                <div className="admin-storefront-slide-top"><span className="admin-storefront-order">Order {slide.sortOrder + 1}</span><span className={`admin-storefront-state${slide.isActive ? ' is-active' : ''}`}>{slide.isActive ? 'Active' : 'Inactive'}</span></div>
                <p className="admin-eyebrow">{slide.eyebrow}</p><h3>{slide.title.replace('\n', ' ')}</h3><p>{slide.description}</p>
                <div className="admin-storefront-slide-actions">
                  <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => startEdit(slide)}>Edit</button>
                  <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => toggleActive(slide)}>{slide.isActive ? 'Deactivate' : 'Activate'}</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {formOpen && (
        <form className="admin-product-form admin-storefront-form" onSubmit={submit}>
          <header className="admin-storefront-form-heading"><div><p className="admin-eyebrow">SLIDE CONTENT</p><h2>{editingId ? 'Edit hero slide' : 'Add hero slide'}</h2></div><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setFormOpen(false)}>Close</button></header>
          <div className="admin-product-form-grid">
            <label className="admin-product-field"><span>Eyebrow *</span><input name="eyebrow" required maxLength="80" value={form.eyebrow} onChange={updateForm} /></label>
            <label className="admin-product-field"><span>Title *</span><textarea name="title" required maxLength="180" rows="2" value={form.title} onChange={updateForm} /><small>Use a new line to emphasize the second title line.</small></label>
            <label className="admin-product-field admin-product-field-wide"><span>Description *</span><textarea name="description" required maxLength="500" rows="3" value={form.description} onChange={updateForm} /></label>
            <label className="admin-product-field admin-product-field-wide"><span>Image URL or site-relative path *</span><input name="image" required maxLength="2048" value={form.image} onChange={updateForm} placeholder="https://… or /images/hero.webp" /></label>
            <label className="admin-product-field admin-product-field-wide"><span>Image alt text *</span><input name="alt" required maxLength="240" value={form.alt} onChange={updateForm} /></label>
            <label className="admin-product-field"><span>Floating note *</span><input name="note" required maxLength="120" value={form.note} onChange={updateForm} /></label>
            <label className="admin-product-field"><span>Floating subnote *</span><input name="subnote" required maxLength="160" value={form.subnote} onChange={updateForm} /></label>
            <label className="admin-product-field"><span>CTA label *</span><input name="ctaLabel" required maxLength="80" value={form.ctaLabel} onChange={updateForm} /></label>
            <label className="admin-product-field"><span>CTA destination *</span><select name="ctaHref" required value={form.ctaHref} onChange={updateForm}><option value="#products">Product collection</option><option value="#offers">Offers section</option><option value="/products">All products page</option></select></label>
            <label className="admin-product-field"><span>Display order *</span><input name="sortOrder" type="number" required min="0" max="10000" step="1" value={form.sortOrder} onChange={updateForm} /></label>
          </div>
          {form.image && <HeroPreview key={`${editingId || 'new'}:${form.image}`} slide={form} />}
          <fieldset className="admin-product-flags"><legend>Homepage visibility</legend><label><input type="checkbox" name="isActive" checked={form.isActive} onChange={updateForm} /><span>Active / visible</span></label></fieldset>
          {error && <div className="admin-product-form-error" role="alert">{error}</div>}
          <div className="admin-product-form-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save slide' : 'Create slide'}</button></div>
        </form>
      )}
    </section>
  )
}

export default AdminStorefront
