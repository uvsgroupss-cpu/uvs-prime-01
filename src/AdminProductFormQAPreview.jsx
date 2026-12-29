import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ProductForm } from './AdminProducts'
import BrandLogo from './BrandLogo'
import './AdminProductFormQAPreview.css'

const DEMO_CATEGORIES = [
  { id: 'qa-category-apparel', name: 'Apparel', parentId: null, sortOrder: 1 },
  { id: 'qa-category-shirts', name: 'T-Shirts', parentId: 'qa-category-apparel', sortOrder: 1 },
]

const INITIAL_ATTRIBUTES = [
  { id: 'qa-attribute-size', name: 'Size', slug: 'size', values: ['S', 'M', 'L'], terms: ['S', 'M', 'L'].map((name) => ({ id: `qa-size-${name}`, name })) },
  { id: 'qa-attribute-colour', name: 'Colour', slug: 'colour', values: ['Black', 'White', 'Navy'], terms: ['Black', 'White', 'Navy'].map((name) => ({ id: `qa-colour-${name}`, name })) },
]

const LOCAL_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])

const INITIAL_FORM = {
  name: 'UVS Prime QA Demo T-Shirt',
  slug: 'uvs-prime-qa-demo-t-shirt',
  brand: 'UVS Prime QA',
  skuPrefix: 'UVS-QA',
  description: 'Local QA demonstration only. Not a real product.',
  image: '',
  badge: '',
  badgeClass: '',
  badgeEnabled: true,
  price: '799',
  originalPrice: '1199',
  gstRate: '5',
  rating: '0',
  reviewCount: '0',
  stock: '4',
  isActive: false,
  isFeatured: false,
  isTrending: false,
  isNewArrival: false,
  categoryId: 'qa-category-shirts',
  categoryIds: ['qa-category-apparel', 'qa-category-shirts'],
  commerceMetadata: {
    taxStatus: 'taxable',
    returnPolicy: 'none',
    returnPolicyDetails: '',
    returnPolicyDesc: '',
    warrantyPolicy: 'none',
    warrantyPolicyDetails: '',
    warrantyPolicyDesc: '',
    secureTransaction: false,
    showSecureBadge: true,
    isReturnable: true,
    sku: '',
    gtin: '',
    manageStock: true,
    stockStatus: 'in_stock',
    soldIndividually: false,
    supplierEmail: '',
    weight: '',
    dimensions: { length: '', width: '', height: '' },
    shippingClass: '',
    freeDelivery: false,
    upsells: [],
    crossSells: [],
    virtual: false,
    downloadable: false,
    purchaseNote: '',
    menuOrder: 0,
    enableReviews: true,
    focusKeyword: 'demo t-shirt',
  },
  productType: 'variable',
  status: 'draft',
  shortDescription: 'Temporary local QA preview data.',
  galleryText: '',
  tagsText: 'cotton, qa-demo',
  seoTitle: 'QA demo t-shirt',
  seoDescription: 'Local demonstration for product form UI testing.',
  variationAttributes: [
    { name: 'Size', values: 'S, M', variation: true, visibleOnProductPage: true },
    { name: 'Colour', values: 'Black, White', variation: true, visibleOnProductPage: true },
  ],
  variants: [
    {
      id: 'qa-variant-s-black',
      sku: 'UVS-QA-S-BLACK',
      attributes: { Size: 'S', Colour: 'Black' },
      price: '799',
      originalPrice: '1199',
      stock: '4',
      weight: '',
      length: '',
      breadth: '',
      height: '',
      image: '',
      galleryText: '',
      gallery: [],
      description: '',
      isActive: true,
    },
    {
      id: 'qa-variant-m-white',
      sku: 'UVS-QA-M-WHITE',
      attributes: { Size: 'M', Colour: 'White' },
      price: '849',
      originalPrice: '1299',
      stock: '0',
      weight: '',
      length: '',
      breadth: '',
      height: '',
      image: '',
      galleryText: '',
      gallery: [],
      description: '',
      isActive: true,
    },
  ],
}

function LocalThumbnailUpload({ value, onChange, disabled, registerUrl, revokeUrl, setLocalFileNotice }) {
  function chooseFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!LOCAL_IMAGE_TYPES.has(file.type)) {
      setLocalFileNotice('For network-safe local previews, choose a PNG, JPEG, GIF, WebP, or AVIF image.')
      return
    }
    setLocalFileNotice('')
    revokeUrl(value)
    const url = URL.createObjectURL(file)
    registerUrl(url)
    onChange(url)
  }

  return (
    <div className="admin-product-form-qa-local-upload">
      <label className="admin-product-button admin-product-button-muted">
        Choose local image
        <input aria-label="Choose local image" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" disabled={disabled} onChange={chooseFile} />
      </label>
      {value && <div className="admin-product-form-qa-local-image">
        {value.startsWith('blob:') && <img src={value} alt="Local image preview" />}
        <span>{value.startsWith('blob:') ? 'Browser-local preview' : 'Image URL'}</span>
        <button type="button" className="admin-product-button admin-product-button-muted" disabled={disabled} onClick={() => { revokeUrl(value); onChange('') }}>Remove</button>
      </div>}
      <small>Local file selection only. No upload request is available in this preview.</small>
    </div>
  )
}

function LocalGalleryUploader({ disabled, maxFiles, onUploaded, registerUrl, setLocalFileNotice }) {
  function chooseFiles(event) {
    const selectedFiles = [...(event.target.files || [])]
    event.target.value = ''
    const files = selectedFiles.filter((file) => LOCAL_IMAGE_TYPES.has(file.type)).slice(0, maxFiles)
    if (files.length !== selectedFiles.length) {
      setLocalFileNotice('Unsupported gallery files were skipped. Choose PNG, JPEG, GIF, WebP, or AVIF images only.')
    } else {
      setLocalFileNotice('')
    }
    for (const file of files) {
      const url = URL.createObjectURL(file)
      registerUrl(url)
      onUploaded({ url })
    }
  }

  return (
    <label className="admin-product-button admin-product-button-muted admin-product-form-qa-local-gallery">
      Add local gallery images
      <input aria-label="Add local gallery images" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple disabled={disabled} onChange={chooseFiles} />
      <small>No server upload</small>
    </label>
  )
}

export default function AdminProductFormQAPreview() {
  const [resetKey, setResetKey] = useState(0)
  const [mockCalls, setMockCalls] = useState([])
  const [localSave, setLocalSave] = useState('')
  const [localFileNotice, setLocalFileNotice] = useState('')
  const [navigationNotice, setNavigationNotice] = useState('')
  const [guardViolation, setGuardViolation] = useState('')
  const attributesRef = useRef(INITIAL_ATTRIBUTES)
  const localUrls = useRef(new Set())
  const nextId = useRef(0)

  const reportGuardViolation = useCallback((message) => {
    const visibleMessage = `QA SAFETY GUARD: ${message}`
    console.error(visibleMessage)
    setGuardViolation(visibleMessage)
  }, [])

  const registerLocalUrl = useCallback((url) => {
    localUrls.current.add(url)
  }, [])

  const revokeLocalUrl = useCallback((url) => {
    if (!url || !localUrls.current.has(url)) return
    URL.revokeObjectURL(url)
    localUrls.current.delete(url)
  }, [])

  useLayoutEffect(() => {
    const originalFetch = window.fetch
    const xhrPrototype = window.XMLHttpRequest?.prototype
    const originalXhrOpen = xhrPrototype?.open
    const originalXhrSend = xhrPrototype?.send
    const originalSendBeacon = navigator.sendBeacon

    window.fetch = (input) => {
      const url = typeof input === 'string' ? input : input?.url || 'unknown URL'
      const message = `Blocked fetch request to ${url}.`
      reportGuardViolation(message)
      return Promise.reject(new Error(message))
    }
    if (xhrPrototype && originalXhrOpen && originalXhrSend) {
      xhrPrototype.open = function guardedOpen(method, url, ...args) {
        this.__productFormQaUrl = String(url)
        return originalXhrOpen.call(this, method, url, ...args)
      }
      xhrPrototype.send = function guardedSend() {
        const message = `Blocked XMLHttpRequest to ${this.__productFormQaUrl || 'unknown URL'}.`
        reportGuardViolation(message)
        throw new Error(message)
      }
    }
    if (originalSendBeacon) {
      navigator.sendBeacon = (url) => {
        reportGuardViolation(`Blocked beacon request to ${url}.`)
        return false
      }
    }

    return () => {
      window.fetch = originalFetch
      if (xhrPrototype && originalXhrOpen && originalXhrSend) {
        xhrPrototype.open = originalXhrOpen
        xhrPrototype.send = originalXhrSend
      }
      if (originalSendBeacon) navigator.sendBeacon = originalSendBeacon
    }
  }, [reportGuardViolation])

  useLayoutEffect(() => () => {
    for (const url of localUrls.current) URL.revokeObjectURL(url)
    localUrls.current.clear()
  }, [])

  const localApiRequest = useCallback(async (path, options = {}) => {
    const method = options.method || 'GET'
    setMockCalls((current) => [...current, `${method} ${path}`])

    if (method === 'GET' && path === '/admin/attributes') {
      return attributesRef.current.map((attribute) => ({ ...attribute, values: [...attribute.values], terms: [...attribute.terms] }))
    }
    if (method === 'GET' && path === '/admin/media/storage') {
      return { provider: 'supabase', configured: true, persistent: true, uploadAvailable: true, limits: { image: 5 * 1024 * 1024 } }
    }
    const termMatch = path.match(/^\/admin\/attributes\/([^/]+)\/terms$/)
    if (method === 'POST' && termMatch) {
      const slug = decodeURIComponent(termMatch[1])
      const attribute = attributesRef.current.find((item) => item.slug === slug)
      if (!attribute || !options.body?.name?.trim()) {
        throw new Error('The local QA attribute-term mock received invalid data.')
      }
      const created = { id: `qa-term-${nextId.current++}`, name: options.body.name.trim() }
      attributesRef.current = attributesRef.current.map((item) => item.id === attribute.id
        ? { ...item, values: [...item.values, created.name], terms: [...item.terms, created] }
        : item)
      return created
    }
    if (method === 'POST' && path === '/admin/product-attributes') {
      return { id: `qa-attribute-${nextId.current++}`, ...options.body, slug: 'qa-local-attribute', terms: [] }
    }
    if ((method === 'POST' && path === '/admin/products') || (method === 'PATCH' && /^\/admin\/products\/[^/]+$/.test(path))) {
      setLocalSave('Local in-memory save simulation completed. No product was created.')
      return { id: 'qa-local-only' }
    }

    throw new Error(`QA local API guard rejected unexpected dependency call: ${method} ${path}`)
  }, [])

  const LocalThumbnailUploader = useCallback((props) => (
    <LocalThumbnailUpload {...props} registerUrl={registerLocalUrl} revokeUrl={revokeLocalUrl} setLocalFileNotice={setLocalFileNotice} />
  ), [registerLocalUrl, revokeLocalUrl])
  const LocalMediaUploader = useCallback((props) => (
    <LocalGalleryUploader {...props} registerUrl={registerLocalUrl} setLocalFileNotice={setLocalFileNotice} />
  ), [registerLocalUrl])

  function resetDemo() {
    for (const url of localUrls.current) URL.revokeObjectURL(url)
    localUrls.current.clear()
    attributesRef.current = INITIAL_ATTRIBUTES
    setMockCalls([])
    setLocalSave('')
    setLocalFileNotice('')
    setNavigationNotice('')
    setGuardViolation('')
    nextId.current = 0
    setResetKey((current) => current + 1)
  }

  return (
    <main className="product-form-qa">
      <div className="product-form-qa-banner">
        <strong>DEVELOPMENT-ONLY ACTUAL FORM QA</strong>
        <span>ProductForm directly · local in-memory API mock · local images · no persistence</span>
      </div>
      <header className="product-form-qa-header">
        <span className="product-form-qa-brand">
          <BrandLogo variant="admin-sidebar" />
          <span><small>PRODUCT FORM QA</small></span>
        </span>
        <span className="product-form-qa-dev-badge">DEVELOPMENT ONLY</span>
      </header>
      <section className="admin-product-form-qa-shell">
        <div className="admin-product-form-qa-toolbar">
          <div>
            <h1>Isolated Product Add / Edit Form QA</h1>
            <p>The real ProductForm component is mounted directly. The protected Admin Product page is not mounted.</p>
            <p><strong>Local demo only:</strong> product, categories, attributes, and saves are held in memory and reset on refresh.</p>
          </div>
          <button type="button" className="admin-product-button admin-product-button-muted" onClick={resetDemo}>Reset local demo</button>
        </div>
        <div className="admin-product-form-qa-guard" role={guardViolation ? 'alert' : 'status'}>
          {guardViolation || 'Network guard armed: fetch, XMLHttpRequest, and beacon requests are blocked while this preview is mounted.'}
        </div>
        {navigationNotice && <p className="admin-product-form-qa-notice" role="status">{navigationNotice}</p>}
        {localSave && <p className="admin-product-form-qa-notice" role="status">{localSave}</p>}
        {localFileNotice && <p className="admin-product-form-qa-notice" role="alert">{localFileNotice}</p>}
        <p className="admin-product-form-qa-mock-log">
          Local mock calls only ({mockCalls.length}): {mockCalls.length ? mockCalls.join(' · ') : 'none yet'}
        </p>
        <ProductForm
          key={resetKey}
          productId={null}
          categories={DEMO_CATEGORIES}
          initialForm={INITIAL_FORM}
          apiRequest={localApiRequest}
          MediaUploader={LocalMediaUploader}
          ThumbnailUploader={LocalThumbnailUploader}
          onGalleryImageRemoved={revokeLocalUrl}
          allowRemoteGalleryPreviews={false}
          onNavigate={(path) => setNavigationNotice(`Local navigation intercepted: ${path}`)}
          onPreviewProduct={(slug) => setNavigationNotice(`Storefront preview blocked in QA mode: ${slug}`)}
          onSaveComplete={() => setLocalSave('Local in-memory save simulation completed. No request or persistence occurred.')}
        />
      </section>
    </main>
  )
}
