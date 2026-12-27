import { useEffect, useRef, useState } from 'react'
import imageCompression from 'browser-image-compression'
import compressionWorkerUrl from 'browser-image-compression/dist/browser-image-compression.js?url'
import { createVendorProduct, updateVendorProduct, uploadVendorProductMedia } from '../../api/vendor-products.api'
import { getCategories } from '../../api/products.api'
import {
  MAX_COMPRESSED_VENDOR_IMAGE_BYTES,
  MAX_VENDOR_GALLERY_IMAGES,
  MAX_VENDOR_VARIANT_IMAGES,
  validateVendorImageFiles,
} from './vendor-product-images.js'

const MAX_COMPRESSED_VENDOR_IMAGE_MB = MAX_COMPRESSED_VENDOR_IMAGE_BYTES / (1024 * 1024)

async function compressVendorImage(file, onProgress) {
  const compressed = await imageCompression(file, {
    maxSizeMB: MAX_COMPRESSED_VENDOR_IMAGE_MB,
    maxWidthOrHeight: 1920,
    useWebWorker: true,
    libURL: compressionWorkerUrl,
    fileType: 'image/webp',
    initialQuality: 0.82,
    onProgress,
  })

  if (compressed.size > MAX_COMPRESSED_VENDOR_IMAGE_BYTES) {
    throw new Error(`${file.name} could not be compressed below 200 KB. Try a smaller image.`)
  }
  if (compressed.type !== 'image/webp') {
    throw new Error(`${file.name} could not be converted to WebP in this browser.`)
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'product-image'
  return new File([compressed], `${baseName}.webp`, {
    type: 'image/webp',
    lastModified: Date.now(),
  })
}

function initialValues(product) {
  return {
    name: product?.name || '',
    description: product?.description || '',
    price: product?.price ?? '',
    originalPrice: product?.originalPrice ?? '',
    stock: product?.stock ?? 0,
    brand: product?.brand || '',
    categoryId: product?.categoryId || '',
  }
}

function createExistingImage(url, label = '') {
  return {
    id: crypto.randomUUID(),
    url,
    preview: url,
    file: null,
    label,
  }
}

function flattenCategories(categories, depth = 0, flattened = []) {
  for (const category of categories) {
    flattened.push({ ...category, depth })
    if (Array.isArray(category.children)) flattenCategories(category.children, depth + 1, flattened)
  }
  return flattened
}

function VendorImagePicker({ title, hint, entries, multiple = false, maxFiles = 1, disabled = false, onSelect, onRemove }) {
  const [dragging, setDragging] = useState(false)
  const [validationError, setValidationError] = useState('')
  const [optimizing, setOptimizing] = useState(false)
  const [optimizationProgress, setOptimizationProgress] = useState(0)
  const inputRef = useRef(null)

  async function chooseFiles(fileList) {
    const result = validateVendorImageFiles(fileList, {
      existingCount: multiple ? entries.length : 0,
      maxFiles: multiple ? maxFiles : 1,
    })
    setValidationError(result.error)
    if (!result.files.length) return

    setOptimizing(true)
    setOptimizationProgress(0)
    try {
      const compressedFiles = []
      for (let index = 0; index < result.files.length; index += 1) {
        setValidationError(`Optimizing image ${index + 1} of ${result.files.length}…`)
        compressedFiles.push(await compressVendorImage(result.files[index], setOptimizationProgress))
      }
      setValidationError('')
      onSelect(compressedFiles)
    } catch (compressionError) {
      setValidationError(compressionError.message || 'This image could not be optimized. Try another image.')
    } finally {
      setOptimizing(false)
      setOptimizationProgress(0)
    }
  }

  const busy = disabled || optimizing

  return (
    <section className="vendor-image-field" aria-label={title}>
      <div className="vendor-image-field-heading">
        <div>
          <h3>{title}</h3>
          <p>{hint}</p>
        </div>
        {multiple && <span>{entries.length}/{maxFiles}</span>}
      </div>
      <div className={`vendor-image-picker${dragging ? ' is-dragging' : ''}`}>
        {entries.length > 0 && (
          <div className={`vendor-image-previews${multiple ? ' is-multiple' : ''}`}>
            {entries.map((entry, index) => (
              <div className="vendor-image-preview" key={entry.id}>
                <img src={entry.preview} alt={entry.label || `${title} preview ${index + 1}`} />
                <button
                  type="button"
                  className="vendor-image-remove"
                  aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}
                  disabled={busy}
                  onClick={() => onRemove(entry.id)}
                >
                  ×
                </button>
                {entry.file && <small>Ready to upload</small>}
              </div>
            ))}
          </div>
        )}
        {(!multiple || entries.length < maxFiles) && (
          <div
            className="vendor-image-dropzone"
            onDragEnter={(event) => { event.preventDefault(); if (!busy) setDragging(true) }}
            onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true) }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
            onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy) chooseFiles(event.dataTransfer.files) }}
          >
            <input
              ref={inputRef}
              className="vendor-image-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple={multiple}
              disabled={busy}
              aria-label={`Choose ${title.toLowerCase()}`}
              onChange={(event) => { chooseFiles(event.target.files); event.target.value = '' }}
            />
            <span className="vendor-image-upload-icon" aria-hidden="true">↑</span>
            <strong>{optimizing ? `Optimizing… ${optimizationProgress}%` : entries.length ? 'Drop to replace or add images' : 'Drag images here'}</strong>
            <span>or</span>
            <button type="button" className="vendor-image-browse" onClick={() => inputRef.current?.click()} disabled={busy}>
              {optimizing ? 'Please wait' : 'Browse files'}
            </button>
            {optimizing && <progress className="vendor-image-progress" max="100" value={optimizationProgress}>{optimizationProgress}%</progress>}
          </div>
        )}
      </div>
      {validationError && <p className={`vendor-image-error${optimizing ? ' is-processing' : ''}`} role={optimizing ? 'status' : 'alert'}>{validationError}</p>}
    </section>
  )
}

export default function VendorProductForm({ product, onCancel, onSaved }) {
  const [values, setValues] = useState(() => initialValues(product))
  const [mainImage, setMainImage] = useState(() => product?.image ? createExistingImage(product.image) : null)
  const [galleryImages, setGalleryImages] = useState(() => (
    Array.isArray(product?.gallery) ? product.gallery.map((image) => createExistingImage(image)) : []
  ))
  const [variantImages, setVariantImages] = useState(() => (
    Array.isArray(product?.variantImages)
      ? product.variantImages.map((variant) => createExistingImage(variant.image, variant.label || ''))
      : []
  ))
  const [categories, setCategories] = useState([])
  const [categoriesLoaded, setCategoriesLoaded] = useState(false)
  const [categoryError, setCategoryError] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploadStatus, setUploadStatus] = useState('')
  const [error, setError] = useState('')
  const previewUrls = useRef(new Set())

  useEffect(() => () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  useEffect(() => {
    let active = true
    getCategories()
      .then((result) => {
        if (!Array.isArray(result)) throw new Error('The category service returned an invalid response.')
        if (active) {
          setCategories(flattenCategories(result))
          setCategoriesLoaded(true)
        }
      })
      .catch((requestError) => {
        if (!active) return
        setCategoryError(requestError.message || 'Product categories could not be loaded.')
        setCategoriesLoaded(true)
      })
    return () => { active = false }
  }, [])

  function createSelectedImage(file, label = '') {
    const preview = URL.createObjectURL(file)
    previewUrls.current.add(preview)
    return { id: crypto.randomUUID(), file, preview, url: '', label }
  }

  function releaseImagePreview(image) {
    if (!image?.file || !image.preview) return
    URL.revokeObjectURL(image.preview)
    previewUrls.current.delete(image.preview)
  }

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
  }

  function selectMainImage([file]) {
    releaseImagePreview(mainImage)
    setMainImage(createSelectedImage(file))
  }

  function selectGalleryImages(files) {
    const selected = files.map((file) => createSelectedImage(file))
    setGalleryImages((current) => [...current, ...selected])
  }

  function removeGalleryImage(id) {
    releaseImagePreview(galleryImages.find((image) => image.id === id))
    setGalleryImages((current) => current.filter((image) => image.id !== id))
  }

  function addVariantImage() {
    if (variantImages.length >= MAX_VENDOR_VARIANT_IMAGES) return
    setVariantImages((current) => [...current, { id: crypto.randomUUID(), label: '', url: '', preview: '', file: null }])
  }

  function updateVariantImage(id, field, value) {
    setVariantImages((current) => current.map((image) => image.id === id ? { ...image, [field]: value } : image))
  }

  function selectVariantImage(id, [file]) {
    const existing = variantImages.find((image) => image.id === id)
    releaseImagePreview(existing)
    const selected = createSelectedImage(file, existing?.label || '')
    setVariantImages((current) => current.map((image) => image.id === id ? selected : image))
  }

  function removeVariantImageFile(id) {
    releaseImagePreview(variantImages.find((image) => image.id === id))
    setVariantImages((current) => current.map((image) => (
      image.id === id ? { ...image, url: '', preview: '', file: null } : image
    )))
  }

  function removeVariantImage(id) {
    releaseImagePreview(variantImages.find((image) => image.id === id))
    setVariantImages((current) => current.filter((image) => image.id !== id))
  }

  async function uploadImage(image) {
    if (!image.file) return image.url
    const uploaded = await uploadVendorProductMedia(image.file)
    if (!uploaded?.url) throw new Error('The image upload service returned an invalid response.')
    return uploaded.url
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    const activeVariantImages = variantImages.filter((image) => image.label.trim() || image.file || image.url)
    if (!mainImage?.file && !mainImage?.url) {
      setError('Add a main product image before saving.')
      return
    }
    if (activeVariantImages.some((image) => !image.label.trim() || (!image.file && !image.url))) {
      setError('Each variation image needs a label and an image.')
      return
    }

    setSaving(true)
    try {
      const uploadCount = 1 + galleryImages.length + activeVariantImages.length
      let completedUploads = 0
      async function uploadWithStatus(image) {
        if (!image.file) return image.url
        setUploadStatus(`Uploading image ${completedUploads + 1} of ${uploadCount}…`)
        const url = await uploadImage(image)
        completedUploads += 1
        return url
      }

      const image = await uploadWithStatus(mainImage)
      const gallery = []
      for (const galleryImage of galleryImages) gallery.push(await uploadWithStatus(galleryImage))
      const savedVariantImages = []
      for (const variant of activeVariantImages) {
        savedVariantImages.push({
          label: variant.label.trim(),
          image: await uploadWithStatus(variant),
        })
      }
      setUploadStatus('Saving product details…')
      const body = {
        name: values.name.trim(),
        description: values.description.trim(),
        image,
        gallery,
        variantImages: savedVariantImages,
        price: Number(values.price),
        originalPrice: values.originalPrice === '' ? null : Number(values.originalPrice),
        stock: Number(values.stock),
        brand: values.brand.trim() || null,
        categoryId: values.categoryId,
      }

      const saved = product
        ? await updateVendorProduct(product.id, body)
        : await createVendorProduct(body)
      onSaved(saved)
    } catch (requestError) {
      setError(requestError.message || 'The product could not be saved.')
    } finally {
      setSaving(false)
      setUploadStatus('')
    }
  }

  return (
    <section className="vendor-product-form-card" aria-labelledby="vendor-product-form-title">
      <div className="vendor-product-form-heading">
        <div>
          <span className="vendor-workspace-eyebrow">PRODUCT CATALOGUE</span>
          <h2 id="vendor-product-form-title">{product ? 'Edit product' : 'Add product'}</h2>
        </div>
        <button type="button" className="vendor-workspace-link" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
      <p className="vendor-product-form-note">
        New listings are saved as drafts and remain hidden from customers until activated through the existing product review workflow.
      </p>
      {error && <p className="vendor-workspace-error" role="alert">{error}</p>}
      {categoryError && <p className="vendor-workspace-error" role="alert">{categoryError}</p>}
      <form className="vendor-product-form" onSubmit={handleSubmit}>
        <label htmlFor="vendor-product-name">Product name</label>
        <input
          id="vendor-product-name"
          required
          minLength={2}
          maxLength={160}
          value={values.name}
          onChange={(event) => update('name', event.target.value)}
        />

        <label htmlFor="vendor-product-description">Description</label>
        <textarea
          id="vendor-product-description"
          required
          minLength={10}
          maxLength={12000}
          rows="5"
          value={values.description}
          onChange={(event) => update('description', event.target.value)}
        />

        <div className="vendor-product-image-grid">
          <VendorImagePicker
            title="Main product image"
            hint="The primary image shown in your catalogue."
            entries={mainImage ? [mainImage] : []}
            disabled={saving}
            onSelect={selectMainImage}
            onRemove={() => {
              releaseImagePreview(mainImage)
              setMainImage(null)
            }}
          />
          <VendorImagePicker
            title="Gallery images"
            hint="Add up to 8 additional product views."
            entries={galleryImages}
            multiple
            maxFiles={MAX_VENDOR_GALLERY_IMAGES}
            disabled={saving}
            onSelect={selectGalleryImages}
            onRemove={removeGalleryImage}
          />
        </div>

        <section className="vendor-variant-images" aria-labelledby="vendor-variant-images-title">
          <div className="vendor-variant-images-heading">
            <div>
              <h3 id="vendor-variant-images-title">Variation images</h3>
              <p>Attach an image to a variation label, such as “Color: Navy” or “Size: Large”.</p>
            </div>
            <button
              type="button"
              className="vendor-workspace-link"
              onClick={addVariantImage}
              disabled={variantImages.length >= MAX_VENDOR_VARIANT_IMAGES || saving}
            >
              Add variation image
            </button>
          </div>
          {variantImages.length === 0
            ? <p className="vendor-variant-images-empty">No variation images added.</p>
            : <div className="vendor-variant-image-list">
                {variantImages.map((variant, index) => (
                  <article className="vendor-variant-image-card" key={variant.id}>
                    <div className="vendor-variant-image-card-heading">
                      <strong>Variation {index + 1}</strong>
                      <button
                        type="button"
                        className="vendor-image-remove-row"
                        onClick={() => removeVariantImage(variant.id)}
                        disabled={saving}
                        aria-label={`Remove variation image ${index + 1}`}
                      >
                        Remove
                      </button>
                    </div>
                    <label htmlFor={`vendor-variant-label-${variant.id}`}>Variation label</label>
                    <input
                      id={`vendor-variant-label-${variant.id}`}
                      value={variant.label}
                      maxLength={100}
                      placeholder="e.g. Color: Navy"
                      disabled={saving}
                      onChange={(event) => updateVariantImage(variant.id, 'label', event.target.value)}
                    />
                    <VendorImagePicker
                      title={`Variation ${index + 1} image`}
                      hint="One image for this variation."
                      entries={variant.preview ? [variant] : []}
                      disabled={saving}
                      onSelect={(files) => selectVariantImage(variant.id, files)}
                      onRemove={() => removeVariantImageFile(variant.id)}
                    />
                  </article>
                ))}
              </div>}
        </section>

        <label htmlFor="vendor-product-category">Category</label>
        <select
          id="vendor-product-category"
          required
          value={values.categoryId}
          onChange={(event) => update('categoryId', event.target.value)}
          disabled={!categoriesLoaded || Boolean(categoryError)}
        >
          <option value="">{categoriesLoaded ? 'Select a category' : 'Loading categories…'}</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {`${'\u00a0'.repeat(category.depth * 2)}${category.name}`}
            </option>
          ))}
        </select>

        <div className="vendor-product-form-grid">
          <div>
            <label htmlFor="vendor-product-price">Price (INR)</label>
            <input
              id="vendor-product-price"
              type="number"
              min="0"
              max="99999999.99"
              step="0.01"
              required
              value={values.price}
              onChange={(event) => update('price', event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="vendor-product-original-price">Original price (optional)</label>
            <input
              id="vendor-product-original-price"
              type="number"
              min="0"
              max="99999999.99"
              step="0.01"
              value={values.originalPrice}
              onChange={(event) => update('originalPrice', event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="vendor-product-stock">Stock quantity</label>
            <input
              id="vendor-product-stock"
              type="number"
              min="0"
              max="2147483647"
              step="1"
              required
              value={values.stock}
              onChange={(event) => update('stock', event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="vendor-product-brand">Brand (optional)</label>
            <input
              id="vendor-product-brand"
              maxLength={120}
              value={values.brand}
              onChange={(event) => update('brand', event.target.value)}
            />
          </div>
        </div>
        <p className="vendor-image-upload-note">Images are converted to WebP (max 1920 px, 200 KB each) and uploaded securely when you save.</p>
        {saving && uploadStatus && <p className="vendor-workspace-notice" role="status">{uploadStatus}</p>}
        <div className="vendor-product-form-actions">
          <button type="submit" className="vendor-workspace-button" disabled={saving || !categoriesLoaded || Boolean(categoryError)}>
            {saving ? 'Saving…' : product ? 'Save changes' : 'Create draft'}
          </button>
          <button type="button" className="vendor-workspace-link" disabled={saving} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </section>
  )
}
