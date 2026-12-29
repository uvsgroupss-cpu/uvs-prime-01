import { useEffect, useMemo, useState } from 'react'
import { getAdminProductCategories, listAdminMedia, updateAdminMedia } from './api/admin-products.api'
import { useMediaStorageStatus } from './useMediaStorageStatus'
import AdminMediaUploader from './AdminMediaUploader'
import './AdminMedia.css'

function ImagePreview({ src, name }) {
  const [failed, setFailed] = useState(false)
  if (failed || !src) {
    return <div className="admin-media-preview-fallback" role="img" aria-label={`Image preview unavailable for ${name}`}><span aria-hidden="true">◇</span><small>Preview unavailable</small></div>
  }
  return <img src={src} alt={`${name} product image`} loading="lazy" onError={() => setFailed(true)} />
}

function previewable(value) {
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    try {
      const path = decodeURIComponent(value.split(/[?#]/, 1)[0])
      return !path.includes('\\')
        && !/%(?:2e|2f|5c)/i.test(path)
        && !/^\/[a-z]:/i.test(path)
        && !path.split('/').some((segment) => segment === '.' || segment === '..')
    } catch {
      return false
    }
  }
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol)
  } catch {
    return false
  }
}

function MediaCard({ product, onSave, saving, storageReady, imageLimit }) {
  const [image, setImage] = useState(product.image)
  const [message, setMessage] = useState('')
  const canPreview = previewable(image)
  const changed = image.trim() !== product.image

  async function submit(event) {
    event.preventDefault()
    setMessage('')
    try {
      const updated = await onSave(product.id, image.trim())
      setImage(updated.image)
      setMessage('Image updated.')
    } catch (error) {
      setMessage(error.message)
    }
  }

  return (
    <article className="admin-media-card">
      <div className="admin-media-preview">
        {canPreview ? <ImagePreview key={`${product.id}-${image}`} src={image} name={product.name} /> : <div className="admin-media-preview-fallback" role="status"><span aria-hidden="true">◇</span><small>Enter a supported image URL or path</small></div>}
      </div>
      <div className="admin-media-product">
        <div><h2>{product.name}</h2><p>{product.category?.name || 'Uncategorised'} <span aria-hidden="true">·</span> {product.slug}</p></div>
      </div>
      <div className="admin-media-card-upload">
        <AdminMediaUploader
          kind="image"
          limit={imageLimit}
          disabled={!storageReady}
          onUploaded={(uploaded) => {
            setImage(uploaded.url)
            setMessage('Image uploaded. Save image to attach it to this product.')
          }}
        />
      </div>
      <form className="admin-media-form" onSubmit={submit}>
        <label>
          <span>Product image URL or site path</span>
          <input type="text" maxLength={2048} value={image} onChange={(event) => { setImage(event.target.value); setMessage('') }} required aria-label={`Image URL or path for ${product.name}`} />
        </label>
        {message && <p className={`admin-media-card-message${message === 'Image updated.' ? ' is-success' : ' is-error'}`} role={message === 'Image updated.' ? 'status' : 'alert'}>{message}</p>}
        <button type="submit" className="admin-product-button admin-product-button-primary" disabled={!changed || saving}>{saving ? 'Saving…' : 'Save image'}</button>
      </form>
    </article>
  )
}

function AdminMedia() {
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 18, total: 0, pages: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ q: '', categoryId: '' })
  const [status, setStatus] = useState('loading')
  const [savingId, setSavingId] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const mediaReadiness = useMediaStorageStatus()
  const storageStatus = mediaReadiness.status
  const storageReady = mediaReadiness.uploadAvailable
  const uploadLimits = mediaReadiness.limits || { image: 10 * 1024 * 1024, video: 100 * 1024 * 1024 }
  const [uploadedVideo, setUploadedVideo] = useState(null)
  const [copyError, setCopyError] = useState('')

  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value) })
    Promise.all([
      listAdminMedia(params),
      getAdminProductCategories(),
    ]).then(([result, categoryRows]) => {
      if (!active) return
      setItems(result.items)
      setPagination(result.pagination)
      setCategories(categoryRows)
      setStatus('ready')
      setError('')
    }).catch((requestError) => {
      if (!active) return
      setError(requestError.message)
      setStatus('error')
    })
    return () => { active = false }
  }, [filters, pagination.page, pagination.limit, reload])

  function applySearch(event) {
    event.preventDefault()
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, q: searchInput.trim() }))
  }

  function changeCategory(event) {
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, categoryId: event.target.value }))
  }

  async function saveImage(productId, image) {
    setSavingId(productId)
    try {
      const updated = await updateAdminMedia(productId, { image })
      setItems((current) => current.map((product) => product.id === productId ? updated : product))
      return updated
    } finally {
      setSavingId('')
    }
  }

  const resultRange = useMemo(() => {
    if (!pagination.total) return '0 products'
    const first = (pagination.page - 1) * pagination.limit + 1
    return `${first}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} products`
  }, [pagination])

  return (
    <section className="admin-media">
      <div className="admin-media-upload-tools">
        <div className="admin-media-upload-tools-copy">
          <p className="admin-eyebrow">UPLOAD FROM YOUR DEVICE</p>
          <h2>Media uploads</h2>
          <p>Upload media to the active storage provider, then attach the returned URL to the relevant content.</p>
        </div>
        {storageStatus === 'loading' && <p className="admin-media-storage-state" role="status">Checking media storage…</p>}
        {storageStatus === 'unavailable' && (
          <p className="admin-media-storage-state is-error" role="alert">
            Durable media storage is unavailable. New media uploads are disabled; existing product image URLs remain available. Ask your administrator to configure server-side Supabase Storage.
          </p>
        )}
        {storageStatus === 'local' && (
          <p className="admin-media-storage-state is-error" role="alert">
            Local filesystem storage is active. Uploads may be lost when the server is replaced and are not shared across instances.
          </p>
        )}
        {storageStatus === 'error' && (
          <p className="admin-media-storage-state is-error" role="alert">
            Storage readiness could not be checked. Refresh the page or try again later.
          </p>
        )}
        {storageStatus === 'ready' && <p className="admin-media-storage-state is-ready" role="status">Persistent storage is ready · image limit {formatFileSize(uploadLimits.image)} · video limit {formatFileSize(uploadLimits.video)}</p>}
        {storageStatus === 'local' && <p className="admin-media-storage-state" role="status">Local upload limits · image {formatFileSize(uploadLimits.image)} · video {formatFileSize(uploadLimits.video)}</p>}
        <div className="admin-media-video-upload">
          <AdminMediaUploader kind="video" limit={uploadLimits.video} disabled={!storageReady} onUploaded={(asset) => { setUploadedVideo(asset); setCopyError('') }} />
          {uploadedVideo && (
            <div className="admin-media-video-result">
              <p>This video is uploaded but not attached to a product or hero slide yet.</p>
              <button type="button" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(uploadedVideo.url)
                  setCopyError('')
                } catch {
                  setCopyError('The URL could not be copied. Select and copy it from the upload result above.')
                }
              }}>Copy video URL</button>
              {copyError && <span role="alert">{copyError}</span>}
            </div>
          )}
        </div>
      </div>

      <div className="admin-media-toolbar">
        <form className="admin-media-filters" onSubmit={applySearch}>
          <label className="admin-media-search">
            <span className="admin-media-sr-only">Search product media</span>
            <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search product name or slug" />
          </label>
          <label>
            <span className="admin-media-sr-only">Filter by category</span>
            <select value={filters.categoryId} onChange={changeCategory}>
              <option value="">All categories</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <button type="submit" className="admin-product-button admin-product-button-muted">Search</button>
        </form>
        <span className="admin-media-count">{resultRange}</span>
      </div>

      <p className="admin-media-guidance">Manage the product cover image using an existing URL or upload a new image. Uploaded files are stored separately until you save the URL to the product.</p>
      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading product media…</div>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><strong>Product media couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setReload((value) => value + 1) }}>Try again</button></div>}
      {status === 'ready' && !items.length && <div className="admin-product-feedback is-empty"><span aria-hidden="true">◇</span><strong>{pagination.total ? 'No products match this search' : 'No product images yet'}</strong><p>{pagination.total ? 'Try a different name, slug, or category.' : 'Product images will appear here when products are added.'}</p></div>}
      {status === 'ready' && items.length > 0 && (
        <>
          <div className="admin-media-grid">
            {items.map((product) => <MediaCard key={product.id} product={product} onSave={saveImage} saving={savingId === product.id} storageReady={storageReady} imageLimit={uploadLimits.image} />)}
          </div>
          <div className="admin-product-pagination">
            <span>{resultRange}</span>
            <div>
              <button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button>
              <span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span>
              <button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'unavailable'
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
}

export default AdminMedia
