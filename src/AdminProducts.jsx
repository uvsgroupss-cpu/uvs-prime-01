import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { catalogReviewFields } from './product-catalog-review'
import {
  addAdminAttributeTerm,
  createAdminProduct,
  createAdminProductAttribute,
  deleteAdminProduct,
  getAdminAttributes,
  getAdminMediaStorageStatus,
  getAdminProduct,
  getAdminProductBrandTaxonomy,
  getAdminProductCategories,
  listAdminProducts,
  saveAdminProduct,
  updateAdminProduct,
} from './api/admin-products.api'
import { apiRequest } from './api/client'
import useConfirmation from './useConfirmation'
import AdminMediaUploader from './AdminMediaUploader'
import AdminThumbnailUpload from './AdminThumbnailUpload'
import { getMediaStorageUiState } from './media-storage-status.js'
import ProductCard from './ProductCard'
import { RETURN_POLICY_OPTIONS, WARRANTY_POLICY_OPTIONS } from './trustBadgeIcons'
import './AdminProducts.css'

const EMPTY_COMMERCE_METADATA = {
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
  weight: null,
  dimensions: { length: null, width: null, height: null },
  shippingClass: '',
  freeDelivery: false,
  upsells: [],
  crossSells: [],
  virtual: false,
  downloadable: false,
  purchaseNote: '',
  menuOrder: 0,
  enableReviews: true,
  focusKeyword: '',
}

const MAX_VARIATION_COMBINATIONS = 100
const MAX_VARIATION_ATTRIBUTES = 8
const MAX_ATTRIBUTE_VALUES = 20
const MAX_GALLERY_IMAGES = 20
const VARIANT_SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

const EMPTY_FORM = {
  name: '',
  slug: '',
  brand: '',
  skuPrefix: '',
  description: '',
  image: '',
  badge: '',
  badgeClass: '',
  badgeEnabled: true,
  price: '',
  originalPrice: '',
  gstRate: '',
  rating: '0',
  reviewCount: '0',
  stock: '0',
  isActive: true,
  isFeatured: false,
  isTrending: false,
  isNewArrival: false,
  categoryId: '',
  categoryIds: [],
  fssaiLicense: '',
  cosmeticLicense: '',
  bisRegistration: '',
  commerceMetadata: EMPTY_COMMERCE_METADATA,
  productType: 'simple',
  status: 'draft',
  shortDescription: '',
  galleryText: '',
  tagsText: '',
  seoTitle: '',
  seoDescription: '',
  variationAttributes: [],
  variants: [],
}

const PRODUCT_DATA_TABS = [
  ['general', 'General'],
  ['inventory', 'Inventory'],
  ['shipping', 'Shipping'],
  ['linked', 'Linked Products'],
  ['attributes', 'Attributes'],
  ['variations', 'Variations'],
  ['advanced', 'Advanced'],
]

function makeSlug(value) {
  return value.toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180)
}

function discountPercent(mrp, sellingPrice) {
  const original = Number(mrp)
  const current = Number(sellingPrice)
  return Number.isFinite(original) && Number.isFinite(current) && original > current && original > 0
    ? (original - current) / original * 100
    : 0
}

function formatDiscountPercent(value) {
  if (value > 0 && value < 0.1) return '<0.1'
  return String(Number(value.toFixed(1)))
}

function currency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))
}

function splitAttributeValues(value) {
  return [...new Set(String(value || '').split(/[|,]/).map((item) => item.trim()).filter(Boolean))]
}

function rawAttributeValues(value) {
  return String(value || '').split(/[|,]/).map((item) => item.trim()).filter(Boolean)
}

function variationAttributesErrors(attributes) {
  const errors = {}
  const names = new Map()
  attributes.forEach((attribute, index) => {
    const name = String(attribute.name || '').trim()
    const nameKey = name.toLowerCase()
    const valueKey = `attribute-values-${index}`
    if (!name) errors[`attribute-name-${index}`] = 'Enter an attribute name.'
    else if (name.length > 80) errors[`attribute-name-${index}`] = 'Attribute names can be no more than 80 characters.'
    else if (name && names.has(nameKey)) errors[`attribute-name-${index}`] = 'Attribute names must be unique.'
    else if (name) names.set(nameKey, index)

    const values = rawAttributeValues(attribute.values)
    if (!values.length) errors[valueKey] = `Choose at least one value for ${name || 'each product attribute'}.`
    else if (values.length > MAX_ATTRIBUTE_VALUES) errors[valueKey] = `Choose no more than ${MAX_ATTRIBUTE_VALUES} values for ${name || 'this attribute'}.`
    else {
      const seenValues = new Set()
      if (values.some((value) => {
        const normalized = value.toLowerCase()
        if (seenValues.has(normalized)) return true
        seenValues.add(normalized)
        return false
      })) errors[valueKey] = `Values for ${name || 'this attribute'} must not be duplicated.`
      else if (values.some((value) => value.length > 80)) errors[valueKey] = 'Attribute values can be no more than 80 characters.'
    }
  })
  if (attributes.length > MAX_VARIATION_ATTRIBUTES) {
    errors[`attribute-name-${MAX_VARIATION_ATTRIBUTES}`] = `A product can have up to ${MAX_VARIATION_ATTRIBUTES} attributes.`
  }
  return errors
}

function countVariationCombinations(attributes) {
  const defining = attributes.filter((attribute) => attribute.variation)
  if (!defining.length) return 0
  let count = 1
  for (const attribute of defining) {
    count *= rawAttributeValues(attribute.values).length
    if (count > MAX_VARIATION_COMBINATIONS) return count
  }
  return count
}

function buildVariationCombinations(attributes) {
  const defining = attributes.filter((attribute) => attribute.variation)
  return defining.reduce((rows, attribute) => {
    const values = rawAttributeValues(attribute.values)
    return rows.flatMap((row) => values.map((value) => ({ ...row, [String(attribute.name || '').trim()]: value })))
  }, [{}])
}

function variationCombinationKey(attributes) {
  return JSON.stringify(Object.entries(attributes)
    .map(([name, value]) => [name.trim().toLowerCase(), String(value).trim().toLowerCase()])
    .sort(([left], [right]) => left.localeCompare(right)))
}

function variantValidationErrors(attributes, variants) {
  const errors = {}
  const defining = attributes.filter((attribute) => attribute.variation)
  const validValues = new Map(defining.map((attribute) => [
    String(attribute.name || '').trim(),
    new Set(rawAttributeValues(attribute.values)),
  ]))
  const skus = new Set()
  const combinations = new Set()

  variants.forEach((variant, index) => {
    const skuKey = `SKU for variation ${index + 1}`
    const mrpKey = `MRP for variation ${index + 1}`
    const priceKey = `Selling price for variation ${index + 1}`
    const stockKey = `Stock quantity for variation ${index + 1}`
    const sku = String(variant.sku || '').trim()
    if (!sku) errors[skuKey] = 'This field is required.'
    else if (sku.length > 80 || !VARIANT_SKU_PATTERN.test(sku)) errors[skuKey] = 'Use up to 80 letters, numbers, periods, underscores, or hyphens; start with a letter or number.'
    else if (skus.has(sku.toLowerCase())) errors[skuKey] = 'Variant SKUs must be unique.'
    skus.add(sku.toLowerCase())

    const price = Number(variant.price)
    const mrp = variant.originalPrice === '' || variant.originalPrice === null ? null : Number(variant.originalPrice)
    const stock = Number(variant.stock)
    if (!Number.isFinite(price) || price < 0 || price > 99999999.99) errors[priceKey] = 'Enter a selling price from 0 to 99,999,999.99.'
    if (mrp !== null && (!Number.isFinite(mrp) || mrp < 0 || mrp > 99999999.99)) errors[mrpKey] = 'Enter an MRP from 0 to 99,999,999.99.'
    else if (mrp !== null && Number.isFinite(price) && mrp < price) {
      errors[mrpKey] = 'MRP must be at least the selling price.'
      errors[priceKey] = 'Selling price cannot be higher than MRP.'
    }
    if (!Number.isInteger(stock) || stock < 0 || stock > 2147483647) errors[stockKey] = 'Stock must be a whole number from 0 to 2,147,483,647.'

    const variantAttributes = Object.fromEntries(Object.entries(variant.attributes || {})
      .map(([name, value]) => [String(name).trim(), String(value).trim()]))
    const attributeEntries = Object.entries(variantAttributes)
    const validCombination = attributeEntries.length === defining.length
      && attributeEntries.every(([name, value]) => validValues.has(name) && validValues.get(name).has(String(value).trim()))
    const combinationKey = variationCombinationKey(variantAttributes)
    if (!validCombination) {
      errors[`variant-combination-${index}`] = 'Each variation must use one valid value for every variation-defining attribute.'
    } else if (combinations.has(combinationKey)) {
      errors[`variant-combination-${index}`] = 'Variation combinations must be unique.'
    }
    combinations.add(combinationKey)
  })
  return errors
}

function inlineValidityMessage(field) {
  if (field.validity.valueMissing) return 'This field is required.'
  if (field.validity.tooShort) return `Enter at least ${field.minLength} characters.`
  if (field.validity.tooLong) return `Enter no more than ${field.maxLength} characters.`
  if (field.validity.typeMismatch) return 'Enter a value in the correct format.'
  if (field.validity.patternMismatch) return 'Use the requested format.'
  if (field.validity.rangeUnderflow) return `Enter a value of at least ${field.min}.`
  if (field.validity.rangeOverflow) return `Enter a value no greater than ${field.max}.`
  if (field.validity.stepMismatch) return 'Enter a value using the allowed increments.'
  return 'Check this value.'
}

function collectInlineValidation(formElement) {
  return [...formElement.elements].reduce((messages, field) => {
    if (!field.willValidate || field.validity.valid) return messages
    const key = field.getAttribute('aria-label') || field.name
    if (key) messages[key] = inlineValidityMessage(field)
    return messages
  }, {})
}

function complianceValidationErrors(form) {
  const errors = {}
  if (form.fssaiLicense && !/^\d{14}$/.test(form.fssaiLicense)) {
    errors.fssaiLicense = 'FSSAI License must be exactly 14 digits.'
  }
  if (form.bisRegistration && !/^R-\d{8}$/.test(form.bisRegistration)) {
    errors.bisRegistration = "BIS must be 'R-' followed by 8 digits."
  }
  if (form.cosmeticLicense && !/^[A-Za-z0-9]+$/.test(form.cosmeticLicense)) {
    errors.cosmeticLicense = 'Cosmetics license must contain only letters and numbers.'
  }
  return errors
}

function categoryHierarchyRows(categories) {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const children = new Map()
  for (const category of categories) {
    const parentId = byId.has(category.parentId) ? category.parentId : null
    const siblings = children.get(parentId) || []
    siblings.push(category)
    children.set(parentId, siblings)
  }
  const sort = (rows) => rows.sort((left, right) =>
    (left.sortOrder || 0) - (right.sortOrder || 0) || left.name.localeCompare(right.name))
  const rows = []
  const visited = new Set()
  function visit(category, depth) {
    if (visited.has(category.id)) return
    visited.add(category.id)
    rows.push({ ...category, depth })
    for (const child of sort(children.get(category.id) || [])) visit(child, depth + 1)
  }
  for (const root of sort(children.get(null) || [])) visit(root, 0)
  for (const category of sort([...categories])) visit(category, 0)
  return rows
}

function categoryPath(category, categoriesById) {
  const names = [category.name]
  let parentId = category.parentId
  const seen = new Set([category.id])
  while (parentId && categoriesById.has(parentId) && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = categoriesById.get(parentId)
    names.unshift(parent.name)
    parentId = parent.parentId
  }
  return names.join(' / ')
}

function downloadCsv(filename, rows) {
  const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`
  const csv = rows.map((row) => row.map(escape).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function parseCsv(text) {
  const rows = []
  let row = []
  let value = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"' && quoted && text[index + 1] === '"') {
      value += '"'
      index += 1
    } else if (character === '"') quoted = !quoted
    else if (character === ',' && !quoted) {
      row.push(value)
      value = ''
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(value)
      if (row.some((cell) => cell.trim())) rows.push(row)
      row = []
      value = ''
    } else value += character
  }
  row.push(value)
  if (row.some((cell) => cell.trim())) rows.push(row)
  if (rows.length < 2) return []
  const headers = rows.shift().map((header) => header.trim())
  return rows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ''])))
}

function normalizeImportRow(row) {
  const aliases = {
    id: 'id',
    name: 'name',
    slug: 'slug',
    sku: 'sku',
    gtin: 'gtin',
    'gtin / upc / ean / isbn': 'gtin',
    type: 'productType',
    status: 'status',
    mrp: 'originalPrice',
    'regular price': 'originalPrice',
    'selling price': 'price',
    'sale price': 'price',
    price: 'price',
    stock: 'stock',
    brand: 'brand',
    categories: 'categories',
    tags: 'tags',
    image: 'image',
    'published date': 'createdAt',
  }
  return Object.fromEntries(Object.entries(row).map(([key, value]) => {
    const normalizedKey = key.trim().toLowerCase()
    return [aliases[normalizedKey] || normalizedKey, value]
  }))
}

function ProductList({ onNavigate }) {
  const [items, setItems] = useState([])
  const [lowStockThreshold, setLowStockThreshold] = useState(0)
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [categories, setCategories] = useState([])
  const [brands, setBrands] = useState([])
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ q: '', categoryId: '', status: '', stockStatus: '', productType: '', brand: '' })
  const [selectedIds, setSelectedIds] = useState([])
  const [bulkAction, setBulkAction] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const importInput = useRef(null)
  const { requestConfirmation, confirmationDialog } = useConfirmation()

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    Promise.all([
      listAdminProducts(query),
      getAdminProductCategories(),
      getAdminProductBrandTaxonomy(),
    ]).then(([result, categoryRows, brandRows]) => {
      if (!active) return
      setItems(result.items)
      setLowStockThreshold(result.lowStockThreshold)
      setPagination(result.pagination)
      setCategories(categoryRows)
      setBrands(brandRows)
      setStatus('ready')
    }).catch((requestError) => {
      if (!active) return
      setError(requestError.message)
      setStatus('error')
    })
    return () => { active = false }
  }, [filters, pagination.page, pagination.limit, reload])

  function applyFilters(event) {
    event.preventDefault()
    const q = searchInput.trim()
    if (q !== filters.q || pagination.page !== 1) {
      setStatus('loading')
      setError('')
      setPagination((current) => ({ ...current, page: 1 }))
      setFilters((current) => ({ ...current, q }))
    }
  }

  function changeFilter(name, value) {
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: value }))
  }

  function retry() {
    setStatus('loading')
    setError('')
    setReload((current) => current + 1)
  }

  async function exportProducts() {
    setError('')
    try {
      const exported = []
      const query = new URLSearchParams({ ...filters, page: '1', limit: '100' })
      for (const [key, value] of [...query.entries()]) if (!value) query.delete(key)
      const firstPage = await listAdminProducts(query)
      exported.push(...firstPage.items)
      for (let pageNumber = 2; pageNumber <= firstPage.pagination.pages; pageNumber += 1) {
        query.set('page', String(pageNumber))
        const result = await listAdminProducts(query)
        exported.push(...result.items)
      }
      downloadCsv('uvs-prime-products.csv', [
        ['ID', 'Name', 'Slug', 'SKU', 'GTIN', 'Type', 'Status', 'MRP', 'Selling Price', 'Stock', 'Brand', 'Categories', 'Tags', 'Image', 'Published Date'],
        ...exported.map((product) => [
          product.id, product.name, product.slug, product.commerceMetadata?.sku || product.skuPrefix,
          product.commerceMetadata?.gtin, product.productType, product.status, product.originalPrice,
          product.price, product.stock, product.brand, (product.categories || []).map((category) => category.name).join('|'),
          (product.tags || []).join('|'), product.image, product.createdAt,
        ]),
      ])
    } catch (requestError) {
      setError(`Product export failed: ${requestError.message}`)
    }
  }

  async function importProducts(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setStatus('loading')
    setError('')
    setNotice('')
    try {
      const text = await file.text()
      const records = (file.name.toLowerCase().endsWith('.json') ? JSON.parse(text) : parseCsv(text)).map(normalizeImportRow)
      if (!Array.isArray(records) || records.length === 0) throw new Error('Import file must contain a non-empty array or CSV rows.')
      if (records.length > 100) throw new Error('Import up to 100 products at a time.')
      let imported = 0
      const failures = []
      for (const [index, row] of records.entries()) {
        try {
          const { id: _id, categories: _categories, createdAt: _createdAt, sku, gtin, ...source } = row
          const numberOrNull = (value) => value === '' || value === null || value === undefined ? null : Number(value)
          const body = {
            ...source,
            name: String(source.name || '').trim(),
            slug: String(source.slug || makeSlug(source.name || '')).trim(),
            description: String(source.description || 'Product imported from catalogue file.'),
            image: String(source.image || '/images/product-placeholder.svg'),
            price: Number(source.price || 0),
            originalPrice: numberOrNull(source.originalPrice),
            gstRate: numberOrNull(source.gstRate),
            rating: Number(source.rating || 0),
            reviewCount: Number(source.reviewCount || 0),
            stock: Number(source.stock || 0),
            isActive: source.isActive === true || source.isActive === 'true',
            isFeatured: source.isFeatured === true || source.isFeatured === 'true',
            isTrending: source.isTrending === true || source.isTrending === 'true',
            isNewArrival: source.isNewArrival === true || source.isNewArrival === 'true',
            badge: source.badge || null,
            badgeClass: source.badgeClass || null,
            badgeEnabled: source.badgeEnabled !== false && source.badgeEnabled !== 'false',
            categoryId: source.categoryId || null,
            productType: source.productType || 'simple',
            status: source.status || 'draft',
            brand: source.brand || null,
            skuPrefix: source.skuPrefix || null,
            shortDescription: source.shortDescription || null,
            gallery: Array.isArray(source.gallery) ? source.gallery : [],
            tags: Array.isArray(source.tags) ? source.tags : String(source.tags || '').split('|').map((tag) => tag.trim()).filter(Boolean),
            seoTitle: source.seoTitle || null,
            seoDescription: source.seoDescription || null,
            variationAttributes: Array.isArray(source.variationAttributes) ? source.variationAttributes : [],
            commerceMetadata: { ...(source.commerceMetadata || {}), sku: source.commerceMetadata?.sku || sku || '', gtin: source.commerceMetadata?.gtin || gtin || '' },
            variants: Array.isArray(source.variants) ? source.variants : [],
          }
          if (body.originalPrice !== null && body.price > body.originalPrice) throw new Error('Selling price cannot exceed MRP.')
          await createAdminProduct(body)
          imported += 1
        } catch (rowError) {
          failures.push(`Row ${index + 1}: ${rowError.message}`)
        }
      }
      setNotice(`Imported ${imported} product${imported === 1 ? '' : 's'}${failures.length ? `; ${failures.length} row${failures.length === 1 ? '' : 's'} failed. ${failures.slice(0, 3).join(' ')}` : '.'}`)
      setStatus('ready')
      setReload((current) => current + 1)
    } catch (requestError) {
      setError(`Product import failed: ${requestError.message}`)
      setStatus('ready')
    }
  }

  async function applyBulkAction() {
    if (!bulkAction || !selectedIds.length) return
    setStatus('loading')
    setError('')
    setNotice('')
    const results = await Promise.allSettled(selectedIds.map((id) => updateAdminProduct(id, {
      status: bulkAction === 'activate' ? 'published' : 'draft',
    })))
    const failed = results.filter((result) => result.status === 'rejected')
    setNotice(`${results.length - failed.length} product${results.length - failed.length === 1 ? '' : 's'} updated${failed.length ? `; ${failed.length} failed: ${failed[0].reason.message}` : '.'}`)
    setSelectedIds([])
    setBulkAction('')
    setStatus('loading')
    setReload((current) => current + 1)
  }

  async function toggleFeatured(product) {
    try {
      await updateAdminProduct(product.id, { isFeatured: !product.isFeatured })
      setItems((current) => current.map((row) => row.id === product.id ? { ...row, isFeatured: !row.isFeatured } : row))
    } catch (requestError) {
      setError(`Could not update featured status: ${requestError.message}`)
    }
  }

  async function duplicate(product) {
    setError('')
    try {
      const detail = await getAdminProduct(product.id)
      const { id: _id, category: _category, categories: _categories, categoryIds: _categoryIds, createdAt: _createdAt, updatedAt: _updatedAt, ...copy } = detail
      const suffix = Date.now().toString(36)
      const body = {
        ...copy,
        name: `${copy.name} (Copy)`,
        slug: `${makeSlug(copy.slug).slice(0, 165)}-copy-${suffix}`,
        status: 'draft',
        isActive: false,
        commerceMetadata: { ...copy.commerceMetadata, sku: '' },
        variants: (copy.variants || []).map((variant, index) => {
          const { id: _variantId, ...variantCopy } = variant
          return { ...variantCopy, sku: `${String(variant.sku).slice(0, 65)}-C${suffix}${index + 1}` }
        }),
      }
      await createAdminProduct(body)
      setNotice(`Draft copy of “${product.name}” created.`)
      setReload((current) => current + 1)
    } catch (requestError) {
      setError(`Could not duplicate product: ${requestError.message}`)
    }
  }

  async function deactivate(product) {
    if (!await requestConfirmation({
      title: `Deactivate “${product.name}”?`,
      description: 'Existing order history will be preserved.',
      confirmLabel: 'Deactivate product',
    })) return
    setStatus('loading')
    try {
      await deleteAdminProduct(product.id)
      setReload((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message)
      setStatus('error')
    }
  }

  const range = useMemo(() => {
    if (!pagination.total) return '0 products'
    const first = (pagination.page - 1) * pagination.limit + 1
    const last = Math.min(pagination.page * pagination.limit, pagination.total)
    return `${first}–${last} of ${pagination.total} products`
  }, [pagination])

  function selectVisible(checked) {
    const visibleIds = new Set(items.map((product) => product.id))
    setSelectedIds((current) => checked
      ? [...new Set([...current, ...visibleIds])]
      : current.filter((id) => !visibleIds.has(id)))
  }

  const allVisibleSelected = items.length > 0 && items.every((product) => selectedIds.includes(product.id))
  const someVisibleSelected = items.some((product) => selectedIds.includes(product.id))
  const hasActiveFilters = Object.values(filters).some(Boolean)
  const hasFilterInput = hasActiveFilters || Boolean(searchInput.trim())
  const activeFilters = [
    ...(filters.q ? [{ key: 'q', label: `Search: ${filters.q}` }] : []),
    ...(filters.status ? [{ key: 'status', label: `Status: ${filters.status === 'published' ? 'Published' : 'Draft / Inactive'}` }] : []),
    ...(filters.categoryId ? [{ key: 'categoryId', label: `Category: ${categories.find((category) => category.id === filters.categoryId)?.name || 'Selected'}` }] : []),
    ...(filters.productType ? [{ key: 'productType', label: `Type: ${filters.productType === 'simple' ? 'Simple' : 'Variable'}` }] : []),
    ...(filters.stockStatus ? [{ key: 'stockStatus', label: `Stock: ${filters.stockStatus.replaceAll('-', ' ')}` }] : []),
    ...(filters.brand ? [{ key: 'brand', label: `Brand: ${filters.brand}` }] : []),
  ]

  function clearFilter(name) {
    if (name === 'q') setSearchInput('')
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: '' }))
  }

  function resetFilters() {
    setSearchInput('')
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters({ q: '', categoryId: '', status: '', stockStatus: '', productType: '', brand: '' })
  }

  return (
    <section className="admin-products">
      {notice && <div className="admin-settings-feedback is-success" role="status">{notice}</div>}
      {error && <div className="admin-product-feedback is-error" role="alert"><strong>Product action failed</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setError('')}>Dismiss</button></div>}
      <div className="admin-products-toolbar">
        <div className="admin-product-list-actions" aria-label="Product catalogue actions">
          <button className="admin-product-button admin-product-button-primary" type="button" onClick={() => onNavigate('/admin/products/new')}>＋ Add new product</button>
          <button className="admin-product-button admin-product-button-muted" type="button" onClick={() => importInput.current?.click()}>Import CSV / JSON</button>
          <input ref={importInput} type="file" accept=".csv,.json,application/json,text/csv" className="admin-product-import-input" onChange={importProducts} />
          <button className="admin-product-button admin-product-button-muted" type="button" onClick={exportProducts}>Export CSV</button>
        </div>
      </div>
      <div className="admin-product-status-tabs" role="group" aria-label="Product status filters">
        {[['', 'All'], ['published', 'Published'], ['inactive', 'Draft / Inactive']].map(([value, label]) => (
          <button type="button" key={value || 'all'} aria-pressed={filters.status === value} className={filters.status === value ? 'is-active' : ''} onClick={() => changeFilter('status', value)}>{label}</button>
        ))}
        <span>{pagination.total.toLocaleString('en-IN')} products</span>
      </div>
      <div className="admin-product-list-controls">
        <form className="admin-products-filters" onSubmit={applyFilters}>
          <label className="admin-product-search">
            <span className="admin-product-sr-only">Search products</span>
            <span className="admin-product-search-icon" aria-hidden="true">⌕</span>
            <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by name, slug or description" />
            {searchInput && <button type="button" className="admin-product-search-clear" aria-label="Clear product search" onClick={() => setSearchInput('')}>×</button>}
          </label>
          <label>
            <span className="admin-product-sr-only">Select a category</span>
            <select value={filters.categoryId} onChange={(event) => changeFilter('categoryId', event.target.value)}>
              <option value="">All categories</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label>
            <span className="admin-product-sr-only">Filter by product type</span>
            <select value={filters.productType} onChange={(event) => changeFilter('productType', event.target.value)}>
              <option value="">All product types</option><option value="simple">Simple</option><option value="variable">Variable</option>
            </select>
          </label>
          <label>
            <span className="admin-product-sr-only">Filter by stock</span>
            <select value={filters.stockStatus} onChange={(event) => changeFilter('stockStatus', event.target.value)}>
              <option value="">All stock</option><option value="in-stock">In stock</option><option value="low-stock">Low stock</option><option value="out-of-stock">Out of stock</option>
            </select>
          </label>
          <label><span className="admin-product-sr-only">Filter by brand</span><select value={filters.brand} onChange={(event) => changeFilter('brand', event.target.value)}><option value="">All brands</option>{brands.map((brand) => <option value={brand.name} key={brand.id}>{brand.name}</option>)}</select></label>
          <button className="admin-product-button admin-product-button-primary admin-product-search-submit" type="submit">Search</button>
        </form>
        <div className="admin-product-bulk-actions">
          <label><span className="admin-product-sr-only">Bulk actions</span><select value={bulkAction} onChange={(event) => setBulkAction(event.target.value)}><option value="">Bulk actions</option><option value="activate">Activate</option><option value="deactivate">Deactivate</option></select></label>
          <button type="button" className="admin-product-button admin-product-button-muted" disabled={!selectedIds.length || !bulkAction} onClick={applyBulkAction}>Apply to {selectedIds.length || 'selected'}</button>
          {selectedIds.length > 0 && (
            <div className="admin-product-selection-summary">
              <span role="status">{selectedIds.length} product{selectedIds.length === 1 ? '' : 's'} selected. Bulk actions apply to all selected products, including products outside the current page or filters.</span>
              <button type="button" className="admin-product-selection-clear" onClick={() => setSelectedIds([])}>Clear selection</button>
            </div>
          )}
        </div>
        {(activeFilters.length > 0 || searchInput.trim()) && (
          <div className="admin-product-active-filters" aria-label="Active product filters">
          <span className="admin-product-active-filters-title">Active filters</span>
          {activeFilters.map((filter) => <button key={filter.key} type="button" className="admin-product-filter-chip" onClick={() => clearFilter(filter.key)} aria-label={`Remove ${filter.label} filter`}>{filter.label}<span aria-hidden="true">×</span></button>)}
          {searchInput.trim() && !filters.q && <span className="admin-product-filter-pending">Search not applied</span>}
          <button type="button" className="admin-product-reset-filters" disabled={!hasFilterInput} onClick={resetFilters}>Reset filters</button>
          </div>
        )}
      </div>
      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading products…</div>}
      {status === 'error' && (
        <div className="admin-product-feedback is-error" role="alert">
          <strong>Products couldn’t load</strong><p>{error}</p>
          <button type="button" className="admin-product-button admin-product-button-muted" onClick={retry}>Try again</button>
        </div>
      )}
      {status === 'ready' && !items.length && (
        <div className="admin-product-feedback is-empty">
          <span aria-hidden="true">◇</span><strong>{pagination.total ? 'No products match these filters' : 'No products yet'}</strong>
          <p>{pagination.total ? 'Try adjusting your search or filters.' : 'Add your first product to begin building the catalogue.'}</p>
        </div>
      )}
      {status === 'ready' && items.length > 0 && (
        <>
          <div className="admin-product-table-wrap">
            <label className="admin-product-mobile-select-all">
              <input
                type="checkbox"
                aria-label="Select all products on this page"
                aria-checked={someVisibleSelected && !allVisibleSelected ? 'mixed' : allVisibleSelected}
                checked={allVisibleSelected}
                ref={(element) => { if (element) element.indeterminate = someVisibleSelected && !allVisibleSelected }}
                onChange={(event) => selectVisible(event.target.checked)}
              />
              <span>Select all {items.length} products on this page</span>
            </label>
            <table className="admin-product-table">
              <thead><tr>
                <th scope="col"><input type="checkbox" aria-label="Select all products on this page" aria-checked={someVisibleSelected && !allVisibleSelected ? 'mixed' : allVisibleSelected} checked={allVisibleSelected} ref={(element) => { if (element) element.indeterminate = someVisibleSelected && !allVisibleSelected }} onChange={(event) => selectVisible(event.target.checked)} /></th>
                <th scope="col">Image</th><th scope="col">Name</th><th scope="col">SKU</th><th scope="col">GTIN / UPC / EAN / ISBN</th><th scope="col">Stock</th><th scope="col">Price</th><th scope="col">Categories</th><th scope="col">Tags</th><th scope="col">Featured</th><th scope="col">Brand</th><th scope="col">Published date</th>
              </tr></thead>
              <tbody>{items.map((product) => (
                <tr key={product.id}>
                  <td className="admin-product-select-cell"><input type="checkbox" aria-label={`Select ${product.name}`} checked={selectedIds.includes(product.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, product.id])] : current.filter((id) => id !== product.id))} /></td>
                  <td className="admin-product-image-cell"><img className="admin-product-table-thumbnail" src={product.image} alt="" loading="lazy" decoding="async" /></td>
                  <td className="admin-product-name-column"><div className="admin-product-name-cell"><strong>{product.name}</strong><small>ID: {product.id}</small><span className="admin-product-type-label">{product.productType === 'variable' ? 'Variable product' : 'Simple product'}</span><span className={`admin-product-catalog-status is-${product.status || (product.isActive ? 'published' : 'draft')}`}>{product.status || (product.isActive ? 'Published' : 'Draft')}</span><span className={`admin-product-visibility is-${product.isActive ? 'active' : 'inactive'}`}>{product.isActive ? 'Active in storefront' : 'Inactive in storefront'}</span><span className="admin-product-row-actions"><button type="button" aria-label={`Edit ${product.name}`} onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}>Edit</button><button type="button" aria-label={`Open full editor for ${product.name}`} onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`)}>Open full editor</button><button type="button" className="is-danger" aria-label={`Deactivate ${product.name}`} onClick={() => deactivate(product)}>Deactivate</button><button type="button" aria-label={`Duplicate ${product.name}`} onClick={() => duplicate(product)}>Duplicate</button></span></div></td>
                  <td data-label="SKU">{product.commerceMetadata?.sku || product.skuPrefix || '—'}</td>
                  <td data-label="GTIN / UPC / EAN / ISBN">{product.commerceMetadata?.gtin || '—'}</td>
                  <td data-label="Stock">
                    <span className={product.stock <= lowStockThreshold ? 'admin-product-stock is-low' : 'admin-product-stock'}>{product.stock > 0 ? (product.stock <= lowStockThreshold ? `Low stock (${product.stock})` : `In stock (${product.stock})`) : 'Out of stock'}</span>
                    {catalogReviewFields(product).length > 0 && <small>Review in editor: {catalogReviewFields(product).join(', ')}</small>}
                  </td>
                  <td data-label="Price"><span className="admin-product-price-cell">{product.originalPrice > product.price && <del>{currency(product.originalPrice)}</del>}<strong>{currency(product.price)}</strong>{product.originalPrice > product.price && <span>{formatDiscountPercent(discountPercent(product.originalPrice, product.price))}% OFF</span>}</span></td>
                  <td data-label="Categories">{(product.categories || []).map((category) => category.name).join(', ') || product.category?.name || '—'}</td>
                  <td data-label="Tags"><span className="admin-product-tags-cell">{(product.tags || []).map((tag) => <span key={tag}>{tag}</span>)}</span></td>
                  <td data-label="Featured"><button type="button" className={`admin-product-featured-toggle${product.isFeatured ? ' is-featured' : ''}`} aria-label={`${product.isFeatured ? 'Remove featured status from' : 'Feature'} ${product.name}`} aria-pressed={product.isFeatured} onClick={() => toggleFeatured(product)}>★</button></td>
                  <td data-label="Brand">{product.brand || '—'}</td>
                  <td data-label="Published date">{product.createdAt ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(product.createdAt)) : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="admin-product-pagination">
            <span>{range}</span>
            <div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div>
          </div>
        </>
      )}
      {confirmationDialog}
    </section>
  )
}

export function ProductForm({
  productId,
  categories,
  onNavigate,
  apiRequest: request = apiRequest,
  MediaUploader = AdminMediaUploader,
  ThumbnailUploader = AdminThumbnailUpload,
  initialForm = EMPTY_FORM,
  onGalleryImageRemoved,
  allowRemoteGalleryPreviews = true,
  onPreviewProduct = (slug) => window.open(`/products/${encodeURIComponent(slug)}`, '_blank', 'noopener,noreferrer'),
  onSaveComplete,
}) {
  const [form, setForm] = useState(initialForm)
  const [baseline, setBaseline] = useState(initialForm)
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(Boolean(productId))
  const [discountHelper, setDiscountHelper] = useState('')
  const [bulkValues, setBulkValues] = useState({ originalPrice: '', price: '', stock: '' })
  const [defaultPreviewVariant, setDefaultPreviewVariant] = useState('')
  const [previewMode, setPreviewMode] = useState('desktop')
  const [activeDataTab, setActiveDataTab] = useState('general')
  const [status, setStatus] = useState(productId ? 'loading' : 'ready')
  const [error, setError] = useState('')
  const [attributeLibrary, setAttributeLibrary] = useState([])
  const [categorySearch, setCategorySearch] = useState('')
  const [selectedLibraryAttribute, setSelectedLibraryAttribute] = useState('')
  const [attributeError, setAttributeError] = useState('')
  const [mediaReadiness, setMediaReadiness] = useState({ status: 'loading', uploadAvailable: false, limits: null })
  const [fieldErrors, setFieldErrors] = useState({})
  const [tagInput, setTagInput] = useState('')
  const { requestConfirmation, confirmationDialog } = useConfirmation()
  const [attributeTermDialog, setAttributeTermDialog] = useState(null)
  const attributeTermDialogRef = useRef(null)
  const attributeTermInputRef = useRef(null)
  const attributeTermTriggerRef = useRef(null)
  const isAttributeTermDialogOpen = Boolean(attributeTermDialog)
  const isDirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const galleryImageCount = form.galleryText.split(',').map((value) => value.trim()).filter(Boolean).length
  const galleryLimitError = galleryImageCount > MAX_GALLERY_IMAGES
    ? `A product can have up to ${MAX_GALLERY_IMAGES} gallery images. Remove ${galleryImageCount - MAX_GALLERY_IMAGES} image${galleryImageCount - MAX_GALLERY_IMAGES === 1 ? '' : 's'} before saving.`
    : ''
  const galleryLimitNotice = galleryLimitError || fieldErrors.gallery
    || (galleryImageCount >= MAX_GALLERY_IMAGES ? 'Gallery limit reached. Remove an image before adding another.' : '')
  const complianceErrors = complianceValidationErrors(form)
  const hasComplianceErrors = Object.keys(complianceErrors).length > 0

  useEffect(() => {
    if (!isDirty) return undefined
    const warn = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty])

  useEffect(() => {
    if (!isAttributeTermDialogOpen) return undefined
    const dialog = attributeTermDialogRef.current
    attributeTermInputRef.current?.focus()

    function handleDialogKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setAttributeTermDialog(null)
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true')
      if (!focusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleDialogKeyDown)
    return () => {
      document.removeEventListener('keydown', handleDialogKeyDown)
      if (attributeTermTriggerRef.current?.isConnected) attributeTermTriggerRef.current.focus()
      attributeTermTriggerRef.current = null
    }
  }, [isAttributeTermDialogOpen])

  useEffect(() => {
    if (!productId) return undefined
    let active = true
    getAdminProduct(productId, request)
      .then((product) => {
        if (!active) return
        const loadedForm = {
          name: product.name,
          slug: product.slug,
          brand: product.brand || '',
          skuPrefix: product.skuPrefix || '',
          description: product.description,
          image: product.image,
          badge: product.badge || '',
          badgeClass: product.badgeClass || '',
          badgeEnabled: product.badgeEnabled !== false,
          price: String(product.price),
          originalPrice: product.originalPrice === null ? '' : String(product.originalPrice),
          gstRate: product.gstRate === null ? '' : String(product.gstRate),
          rating: String(product.rating),
          reviewCount: String(product.reviewCount),
          stock: String(product.stock),
          isActive: product.isActive,
          isFeatured: product.isFeatured,
          isTrending: product.isTrending,
          isNewArrival: product.isNewArrival,
          categoryId: product.categoryId || '',
          categoryIds: product.categoryIds || [],
          fssaiLicense: product.fssaiLicense || '',
          cosmeticLicense: product.cosmeticLicense || '',
          bisRegistration: product.bisRegistration || '',
          commerceMetadata: {
            ...EMPTY_COMMERCE_METADATA,
            ...(product.commerceMetadata || {}),
            returnPolicyDesc: product.commerceMetadata?.returnPolicyDesc ?? product.commerceMetadata?.returnPolicyDetails ?? '',
            warrantyPolicyDesc: product.commerceMetadata?.warrantyPolicyDesc ?? product.commerceMetadata?.warrantyPolicyDetails ?? '',
            dimensions: { ...EMPTY_COMMERCE_METADATA.dimensions, ...(product.commerceMetadata?.dimensions || {}) },
          },
          productType: product.productType || 'simple',
          status: product.status || (product.isActive ? 'published' : 'archived'),
          shortDescription: product.shortDescription || '',
          galleryText: (product.gallery || []).join(', '),
          tagsText: (product.tags || []).join(', '),
          seoTitle: product.seoTitle || '',
          seoDescription: product.seoDescription || '',
          variationAttributes: (Array.isArray(product.variationAttributes) ? product.variationAttributes : [])
            .filter((attribute) => attribute && typeof attribute === 'object')
            .map((attribute) => ({
            name: attribute.name,
            values: (Array.isArray(attribute.values) ? attribute.values : []).join(', '),
            variation: attribute.variation !== false,
            visibleOnProductPage: attribute.visibleOnProductPage !== false,
            })),
          variants: (product.variants || []).map((variant) => ({
            ...variant,
            price: String(variant.price),
            originalPrice: variant.originalPrice === null ? '' : String(variant.originalPrice),
            stock: String(variant.stock),
            weight: variant.weight === null ? '' : String(variant.weight),
            length: variant.length === null ? '' : String(variant.length),
            breadth: variant.breadth === null ? '' : String(variant.breadth),
            height: variant.height === null ? '' : String(variant.height),
            image: variant.image || '',
            galleryText: (variant.gallery || []).join(', '),
            description: variant.commerceMetadata?.description || '',
          })),
        }
        setForm(loadedForm)
        setBaseline(loadedForm)
        setSlugManuallyEdited(true)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [productId, request])

  useEffect(() => {
    let active = true
    getAdminAttributes(request)
      .then((result) => {
        const attributes = Array.isArray(result) ? result : result?.items
        if (!Array.isArray(attributes)) throw new Error('The attributes service returned an invalid response.')
        if (active) setAttributeLibrary(attributes
          .filter((attribute) => attribute && typeof attribute === 'object')
          .map((attribute) => ({ ...attribute, terms: Array.isArray(attribute.terms) ? attribute.terms : [] })))
      })
      .catch((requestError) => { if (active) setAttributeError(requestError.message) })
    return () => { active = false }
  }, [request])

  useEffect(() => {
    let active = true
    getAdminMediaStorageStatus(request)
      .then((result) => {
        if (!active) return
        setMediaReadiness(getMediaStorageUiState(result))
      })
      .catch(() => {
        if (active) setMediaReadiness({ status: 'error', uploadAvailable: false, limits: null })
      })
    return () => { active = false }
  }, [request])

  const orderedCategories = useMemo(() => categoryHierarchyRows(categories), [categories])
  const categoriesById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories])

  function updateField(event) {
    const { name, value, checked, type } = event.target
    setFieldErrors((current) => ({ ...current, [name]: '' }))
    if (name === 'price') setDiscountHelper('')
    if (name === 'originalPrice' && discountHelper !== '' && value !== '') {
      const percent = Number(discountHelper)
      const mrp = Number(value)
      if (Number.isFinite(percent) && percent >= 0 && percent <= 100 && Number.isFinite(mrp) && mrp >= 0) {
        setForm((current) => ({ ...current, originalPrice: value, price: (mrp * (1 - percent / 100)).toFixed(2) }))
        return
      }
    }
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  function updateMetadata(event) {
    const { name, value, checked, type } = event.target
    setFieldErrors((current) => ({ ...current, [name]: '' }))
    const [group, field] = name.split('.')
    setForm((current) => ({
      ...current,
      commerceMetadata: {
        ...current.commerceMetadata,
        ...(group === 'dimensions'
          ? { dimensions: { ...current.commerceMetadata.dimensions, [field]: type === 'checkbox' ? checked : value } }
          : { [name]: type === 'checkbox' ? checked : value }),
      },
    }))
  }

  function updateProductName(value) {
    setFieldErrors((current) => ({ ...current, name: '', slug: '' }))
    setForm((current) => ({
      ...current,
      name: value,
      ...(!slugManuallyEdited ? { slug: makeSlug(value) } : {}),
    }))
  }

  function updateDiscountHelper(value) {
    setDiscountHelper(value)
    const percent = Number(value)
    const mrp = Number(form.originalPrice)
    if (value !== '' && Number.isFinite(percent) && percent >= 0 && percent <= 100 && Number.isFinite(mrp) && mrp >= 0) {
      setForm((current) => ({ ...current, price: (mrp * (1 - percent / 100)).toFixed(2) }))
    }
  }

  function updateAttribute(index, key, value) {
    const errorKey = key === 'name' ? `attribute-name-${index}` : key === 'values' ? `attribute-values-${index}` : null
    if (errorKey) setFieldErrors((current) => {
      const next = { ...current, [errorKey]: '' }
      if (key === 'name' || key === 'values') {
        Object.keys(next).filter((field) => field.startsWith('variant-combination-')).forEach((field) => { next[field] = '' })
      }
      return next
    })
    setForm((current) => ({
      ...current,
      variationAttributes: current.variationAttributes.map((attribute, attributeIndex) =>
        attributeIndex === index ? { ...attribute, [key]: value } : attribute),
    }))
  }

  function addGlobalAttribute(attribute) {
    if (!attribute) return
    if (!form.variationAttributes.some((item) => item.name.toLowerCase() === attribute.name.toLowerCase())
      && form.variationAttributes.length >= MAX_VARIATION_ATTRIBUTES) {
      setError(`A product can have up to ${MAX_VARIATION_ATTRIBUTES} attributes. Remove one before adding another.`)
      return
    }
    setForm((current) => {
      if (current.variationAttributes.some((item) => item.name.toLowerCase() === attribute.name.toLowerCase())) return current
      return {
        ...current,
        variationAttributes: [...current.variationAttributes, {
          name: attribute.name,
          values: (Array.isArray(attribute.terms) ? attribute.terms : []).map((term) => term.name).join(', '),
          variation: true,
          visibleOnProductPage: true,
        }],
      }
    })
  }

  function setAttributeTerms(index, terms) {
    const values = terms.map((term) => String(term).trim()).filter(Boolean)
    const normalized = new Set()
    const hasDuplicate = values.some((value) => {
      const key = value.toLowerCase()
      if (normalized.has(key)) return true
      normalized.add(key)
      return false
    })
    if (values.length > MAX_ATTRIBUTE_VALUES || hasDuplicate || values.some((value) => value.length > 80)) {
      const message = values.length > MAX_ATTRIBUTE_VALUES
        ? `Choose no more than ${MAX_ATTRIBUTE_VALUES} values for this attribute.`
        : hasDuplicate
          ? 'Attribute values must not be duplicated.'
          : 'Attribute values can be no more than 80 characters.'
      setFieldErrors((current) => ({ ...current, [`attribute-values-${index}`]: message }))
      setError(message)
      return
    }
    updateAttribute(index, 'values', values.join(', '))
  }

  function addNewAttributeTerm(attribute, index, event) {
    attributeTermTriggerRef.current = event.currentTarget
    setAttributeTermDialog({ attribute, index, name: '' })
  }

  async function saveNewAttributeTerm() {
    const { attribute, index, name } = attributeTermDialog || {}
    if (!attribute || !name?.trim()) return
    try {
      const created = await addAdminAttributeTerm(attribute.slug, { name: name.trim() }, request)
      setAttributeLibrary((current) => current.map((item) => item.id === attribute.id
        ? { ...item, terms: [...item.terms, created], values: [...item.values, created.name] }
        : item))
      const values = splitAttributeValues(form.variationAttributes[index].values)
      setAttributeTerms(index, [...values, created.name])
      setAttributeError('')
      setAttributeTermDialog(null)
    } catch (requestError) {
      setAttributeError(requestError.message)
    }
  }

  async function addMissingVariations(oneOnly = false) {
    const attributeErrors = variationAttributesErrors(form.variationAttributes)
    if (Object.keys(attributeErrors).length) {
      setFieldErrors(attributeErrors)
      setError('Review the variation attributes and values before generating combinations.')
      return
    }
    const combinationCount = countVariationCombinations(form.variationAttributes)
    if (!combinationCount) {
      setError('Add at least one variation attribute and its values first.')
      return
    }
    if (combinationCount > MAX_VARIATION_COMBINATIONS) {
      setError(`This would create more than ${MAX_VARIATION_COMBINATIONS} combinations. Reduce the selected values.`)
      return
    }
    if (form.variants.length > MAX_VARIATION_COMBINATIONS) {
      setError(`A product can have up to ${MAX_VARIATION_COMBINATIONS} variants. Remove existing variants before generating more.`)
      return
    }
    const choices = buildVariationCombinations(form.variationAttributes)
    const known = new Set(form.variants.map((variant) => variationCombinationKey(variant.attributes)))
    const missing = choices.filter((attributes) => !known.has(variationCombinationKey(attributes)))
    if (!missing.length) {
      setError('Every selected combination already exists.')
      return
    }
    const additions = oneOnly ? missing.slice(0, 1) : missing
    if (form.variants.length + additions.length > MAX_VARIATION_COMBINATIONS) {
      setError(`A product can have up to ${MAX_VARIATION_COMBINATIONS} variants. Remove existing variants or generate fewer combinations.`)
      return
    }
    if (!await requestConfirmation({
      title: `Add ${additions.length} new variation${additions.length === 1 ? '' : 's'}?`,
      description: 'New variations will be added with the default price and zero stock. You can edit their details before saving.',
      confirmLabel: `Add ${additions.length === 1 ? 'variation' : 'variations'}`,
      tone: 'primary',
    })) return
    const skuBase = (form.slug.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'PRODUCT').slice(0, 76)
    setForm((current) => ({
      ...current,
      variants: [...current.variants, ...additions.map((attributes, index) => ({
        id: undefined,
        sku: `${skuBase}-${current.variants.length + index + 1}`,
        attributes,
        price: current.price || '0',
        originalPrice: '',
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
      }))],
    }))
    setError('')
  }

  function updateVariant(index, key, value) {
    const fieldLabel = {
      sku: `SKU for variation ${index + 1}`,
      price: `Selling price for variation ${index + 1}`,
      originalPrice: `MRP for variation ${index + 1}`,
      stock: `Stock quantity for variation ${index + 1}`,
    }[key]
    if (fieldLabel) setFieldErrors((current) => ({
      ...current,
      [fieldLabel]: '',
      ...(key === 'sku' ? { [`variant-combination-${index}`]: '' } : {}),
    }))
    setForm((current) => ({
      ...current,
      variants: current.variants.map((variant, variantIndex) =>
        variantIndex === index ? { ...variant, [key]: value } : variant),
    }))
  }

  function updateGalleryUrls(urls) {
    setFieldErrors((current) => ({ ...current, gallery: '' }))
    setForm((current) => ({ ...current, galleryText: urls.join(', ') }))
  }

  async function navigateFromForm(path) {
    if (isDirty && !await requestConfirmation({
      title: 'Discard your unsaved product changes?',
      description: 'Your edits have not been saved and will be lost if you leave this page.',
      confirmLabel: 'Discard changes',
    })) return
    onNavigate(path)
  }

  function removeGalleryImage(index, gallery) {
    onGalleryImageRemoved?.(gallery[index])
    updateGalleryUrls(gallery.filter((_, itemIndex) => itemIndex !== index))
  }

  function moveGalleryImage(index, offset) {
    const gallery = form.galleryText.split(',').map((value) => value.trim()).filter(Boolean)
    const targetIndex = index + offset
    if (targetIndex < 0 || targetIndex >= gallery.length) return
    ;[gallery[index], gallery[targetIndex]] = [gallery[targetIndex], gallery[index]]
    updateGalleryUrls(gallery)
  }

  function addProductTag(value = tagInput) {
    const additions = value.split(',').map((tag) => tag.trim()).filter(Boolean)
    if (!additions.length) return
    const tags = form.tagsText.split(',').map((tag) => tag.trim()).filter(Boolean)
    for (const tag of additions) {
      if (!tags.some((current) => current.toLowerCase() === tag.toLowerCase())) tags.push(tag)
    }
    setForm((current) => ({ ...current, tagsText: tags.join(', ') }))
    setTagInput('')
  }

  function removeProductTag(indexToRemove) {
    setForm((current) => ({
      ...current,
      tagsText: current.tagsText.split(',').map((tag) => tag.trim()).filter(Boolean)
        .filter((_, index) => index !== indexToRemove).join(', '),
    }))
  }

  function applyBulkValues() {
    const updates = Object.fromEntries(Object.entries(bulkValues).filter(([, value]) => value !== ''))
    if (!Object.keys(updates).length) {
      setError('Enter an MRP, selling price, or stock quantity to apply.')
      return
    }
    if (updates.stock !== undefined && (!Number.isInteger(Number(updates.stock)) || Number(updates.stock) < 0 || Number(updates.stock) > 2147483647)) {
      setError('Bulk stock quantity must be a whole number from 0 to 2,147,483,647.')
      return
    }
    const invalidPrice = form.variants.some((variant) => {
      const mrp = updates.originalPrice === undefined ? Number(variant.originalPrice) : Number(updates.originalPrice)
      const price = updates.price === undefined ? Number(variant.price) : Number(updates.price)
      return Number.isFinite(mrp) && mrp > 0 && price > mrp
    })
    if (invalidPrice) {
      setError('Selling price cannot be higher than MRP (Maximum Retail Price).')
      return
    }
    setForm((current) => ({
      ...current,
      variants: current.variants.map((variant) => ({ ...variant, ...updates })),
    }))
    setError('')
  }

  async function saveAttributeForReuse(index) {
    const attribute = form.variationAttributes[index]
    const validationErrors = variationAttributesErrors(form.variationAttributes)
    if (validationErrors[`attribute-name-${index}`] || validationErrors[`attribute-values-${index}`]) {
      setFieldErrors((current) => ({ ...current, ...validationErrors }))
      setError('Review the attribute name and values before saving it for reuse.')
      return
    }
    try {
      const saved = await createAdminProductAttribute({
        name: attribute.name.trim(),
        values: splitAttributeValues(attribute.values),
      }, request)
      setAttributeLibrary((current) => [...current.filter((item) => item.id !== saved.id), saved])
      setAttributeError('')
    } catch (requestError) {
      setAttributeError(requestError.message)
    }
  }

  async function submit(event) {
    event.preventDefault()
    const inlineErrors = collectInlineValidation(event.currentTarget)
    const currentComplianceErrors = complianceValidationErrors(form)
    setFieldErrors({ ...inlineErrors, ...currentComplianceErrors })
    if (Object.keys(currentComplianceErrors).length) {
      const fieldName = Object.keys(currentComplianceErrors)[0]
      const invalidComplianceField = event.currentTarget.elements.namedItem(fieldName)
      invalidComplianceField?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      invalidComplianceField?.focus()
      return
    }
    const invalidField = [...event.currentTarget.elements].find((field) =>
      field.willValidate
      && !(form.productType === 'simple' && field.closest('#admin-product-panel-variations'))
      && !field.validity.valid)
    if (invalidField) {
      for (let parent = invalidField.parentElement; parent; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true
      }
      window.requestAnimationFrame(() => {
        invalidField.scrollIntoView({ behavior: 'smooth', block: 'center' })
        invalidField.reportValidity()
      })
      return
    }
    const saveAsDraft = event.nativeEvent.submitter?.value === 'draft'
    const attributeErrors = variationAttributesErrors(form.variationAttributes)
    if (form.productType === 'variable' && form.variants.length > MAX_VARIATION_COMBINATIONS) {
      const message = `A product can have up to ${MAX_VARIATION_COMBINATIONS} variants. Remove excess variants before saving.`
      setError(message)
      return
    }
    const variantErrors = form.productType === 'variable'
      ? variantValidationErrors(form.variationAttributes, form.variants)
      : {}
    if (galleryLimitError) {
      setFieldErrors((current) => ({ ...current, gallery: galleryLimitError }))
      setError(galleryLimitError)
      return
    }
    if (Object.keys(attributeErrors).length || Object.keys(variantErrors).length) {
      setFieldErrors((current) => ({ ...current, ...attributeErrors, ...variantErrors }))
      if (form.productType === 'simple' && Object.keys(attributeErrors).length) {
        setActiveDataTab('attributes')
        const settings = document.getElementById('admin-product-data-settings')
        if (settings instanceof HTMLDetailsElement) settings.open = true
      }
      setError(form.productType === 'variable'
        ? 'Review the product attributes and variation details before saving.'
        : 'Review the product attributes before saving.')
      return
    }
    if (form.productType === 'simple'
      && form.originalPrice !== ''
      && Number(form.price) > Number(form.originalPrice)) {
      setFieldErrors((current) => ({
        ...current,
        price: 'Selling price cannot be higher than MRP (Maximum Retail Price).',
        originalPrice: 'MRP must be at least the selling price.',
      }))
      setError('Selling price cannot be higher than MRP (Maximum Retail Price).')
      return
    }
    if (!form.image.trim()) {
      setFieldErrors((current) => ({ ...current, image: 'Choose or enter a product thumbnail before saving.' }))
      setError('Choose or enter a product thumbnail before saving.')
      return
    }
    const categoryIds = [...new Set([...(form.categoryIds || []), ...(form.categoryId ? [form.categoryId] : [])])]
    if (categoryIds.length > 20) {
      setError('Select no more than 20 product categories.')
      return
    }
    setStatus('saving')
    setError('')
    const values = {
      ...form,
      badge: form.badge.trim() || null,
      badgeClass: form.badgeClass.trim() || null,
      badgeEnabled: form.badgeEnabled,
      brand: form.brand.trim() || null,
      price: Number(form.price),
      originalPrice: form.originalPrice === '' ? null : Number(form.originalPrice),
      gstRate: form.gstRate === '' ? null : Number(form.gstRate),
      rating: Number(form.rating),
      reviewCount: Number(form.reviewCount),
      stock: Number(form.stock),
      productType: form.productType,
      status: form.status,
      shortDescription: form.shortDescription.trim() || null,
      gallery: form.galleryText.split(',').map((value) => value.trim()).filter(Boolean),
      tags: form.tagsText.split(',').map((value) => value.trim()).filter(Boolean),
      seoTitle: form.seoTitle.trim() || null,
      seoDescription: form.seoDescription.trim() || null,
      variationAttributes: form.variationAttributes.map((attribute) => ({
        name: attribute.name.trim(),
        values: splitAttributeValues(attribute.values),
        variation: attribute.variation,
        visibleOnProductPage: attribute.visibleOnProductPage !== false,
      })),
      variants: form.variants,
      categoryId: form.categoryId || null,
      categoryIds: [...new Set([...(form.categoryIds || []), ...(form.categoryId ? [form.categoryId] : [])])],
      fssaiLicense: form.fssaiLicense || null,
      cosmeticLicense: form.cosmeticLicense || null,
      bisRegistration: form.bisRegistration || null,
    }
    if (saveAsDraft) values.status = 'draft'
    delete values.galleryText
    delete values.tagsText
    values.variants = form.variants.map((variant) => {
      const { galleryText, ...fields } = variant
      return {
        ...fields,
        gallery: (galleryText || '').split(',').map((value) => value.trim()).filter(Boolean),
      }
    }).map((variant) => ({
      ...variant,
      price: Number(variant.price),
      originalPrice: variant.originalPrice === '' ? null : Number(variant.originalPrice),
      stock: Number(variant.stock),
      weight: variant.weight === '' ? null : Number(variant.weight),
      length: variant.length === '' ? null : Number(variant.length),
      breadth: variant.breadth === '' ? null : Number(variant.breadth),
      height: variant.height === '' ? null : Number(variant.height),
      image: variant.image.trim() || null,
      commerceMetadata: { ...(variant.commerceMetadata || {}), description: variant.description || '' },
    }))
    values.skuPrefix = form.skuPrefix.trim() || null
    values.commerceMetadata = {
      ...form.commerceMetadata,
      weight: form.commerceMetadata.weight === '' || form.commerceMetadata.weight === null ? null : Number(form.commerceMetadata.weight),
      dimensions: Object.fromEntries(Object.entries(form.commerceMetadata.dimensions).map(([key, value]) => [key, value === '' || value === null ? null : Number(value)])),
      menuOrder: Number(form.commerceMetadata.menuOrder || 0),
    }
    if (values.commerceMetadata.supplierEmail === '') values.commerceMetadata.supplierEmail = ''
    if (form.productType === 'variable') {
      if (!values.variants.length) {
        setError('Add at least one variation before saving this product.')
        setStatus('ready')
        return
      }
      const activeVariants = values.variants.filter((variant) => variant.isActive)
      values.price = Math.min(...(activeVariants.length ? activeVariants : values.variants).map((variant) => variant.price))
      values.stock = activeVariants.reduce((sum, variant) => sum + variant.stock, 0)
      values.originalPrice = null
    } else {
      values.variants = []
    }
    const payload = values
    try {
      await saveAdminProduct(productId, payload, crypto.randomUUID(), request)
      if (onSaveComplete) {
        onSaveComplete(payload)
        setStatus('ready')
      }
      onNavigate('/admin/products')
    } catch (requestError) {
      setError(requestError.message)
      setStatus('ready')
    }
  }

  if (status === 'loading') return <div className="admin-product-feedback" role="status">Loading product…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Product couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => navigateFromForm('/admin/products')}>Back to products</button></div>

  const saving = status === 'saving'
  const visibleCategories = orderedCategories.filter((category) =>
    categoryPath(category, categoriesById).toLowerCase().includes(categorySearch.trim().toLowerCase()))
  const selectedProductCategoryIds = new Set([...(form.categoryIds || []), ...(form.categoryId ? [form.categoryId] : [])])
  const selectedCategoryNames = [...selectedProductCategoryIds]
    .map((categoryId) => categoriesById.get(categoryId)?.name?.trim().toLowerCase())
    .filter(Boolean)
  const showFssaiLicense = selectedCategoryNames.includes('food') || Boolean(form.fssaiLicense)
  const showCosmeticLicense = selectedCategoryNames.includes('cosmetics') || Boolean(form.cosmeticLicense)
  const showBisRegistration = selectedCategoryNames.includes('electronics') || Boolean(form.bisRegistration)
  function toggleProductCategory(categoryId, checked) {
    if (checked && !selectedProductCategoryIds.has(categoryId) && selectedProductCategoryIds.size >= 20) {
      setError('Select no more than 20 product categories.')
      return
    }
    setForm((current) => ({
      ...current,
      categoryIds: checked
        ? [...new Set([...current.categoryIds, categoryId])]
        : current.categoryIds.filter((id) => id !== categoryId),
      categoryId: !checked && current.categoryId === categoryId ? '' : current.categoryId,
    }))
  }
  function toggleGlobalAttribute(attribute, checked) {
    if (checked && form.variationAttributes.length >= MAX_VARIATION_ATTRIBUTES) {
      setError(`A product can have up to ${MAX_VARIATION_ATTRIBUTES} attributes. Remove one before adding another.`)
      return
    }
    setForm((current) => {
      const existing = current.variationAttributes.find((item) => item.name.toLowerCase() === attribute.name.toLowerCase())
      if (!checked) {
        if (existing?.variation) return current
        return { ...current, variationAttributes: current.variationAttributes.filter((item) => item.name.toLowerCase() !== attribute.name.toLowerCase()) }
      }
      if (existing) return current
      return {
        ...current,
        variationAttributes: [...current.variationAttributes, {
          name: attribute.name,
          values: '',
          variation: false,
          visibleOnProductPage: true,
        }],
      }
    })
  }
  function updateGlobalAttributeTerms(name, term, checked) {
    const existing = form.variationAttributes.find((attribute) => attribute.name.toLowerCase() === name.toLowerCase())
    if (checked && splitAttributeValues(existing?.values).length >= 20) {
      setError(`Choose up to 20 values for ${name}.`)
      return
    }
    setForm((current) => ({
      ...current,
      variationAttributes: current.variationAttributes.map((attribute) => {
        if (attribute.name.toLowerCase() !== name.toLowerCase()) return attribute
        const values = splitAttributeValues(attribute.values)
        return {
          ...attribute,
          values: (checked ? [...values, term] : values.filter((value) => value !== term)).join(', '),
        }
      }),
    }))
  }
  const previewVariant = form.productType === 'variable'
    ? form.variants.find((variant) => (variant.id || variationCombinationKey(variant.attributes)) === defaultPreviewVariant)
      || form.variants.find((variant) => variant.isActive)
      || form.variants[0]
    : null
  const previewPrice = previewVariant ? previewVariant.price : form.price
  const previewMrp = previewVariant ? previewVariant.originalPrice : form.originalPrice
  const previewImage = previewVariant?.image || form.image
  const totalStock = form.productType === 'variable'
    ? form.variants.filter((variant) => variant.isActive).reduce((total, variant) => total + (Number(variant.stock) || 0), 0)
    : Number(form.stock) || 0
  const discount = discountPercent(previewMrp, previewPrice)
  const previewProduct = {
    id: 'admin-product-preview',
    name: form.name.trim() || 'Your product name',
    description: form.shortDescription.trim() || form.description.trim() || 'Your product description',
    image: previewImage,
    badge: form.badge,
    badgeClass: form.badgeClass,
    badgeEnabled: form.badgeEnabled,
    price: previewPrice === '' ? 'Set a price' : currency(previewPrice),
    original: discount > 0 ? currency(previewMrp) : '',
    rating: Number(form.rating || 0).toFixed(1),
    reviews: `(${Number(form.reviewCount || 0).toLocaleString('en-IN')})`,
    stock: totalStock,
    inStock: totalStock > 0,
    productType: form.productType,
  }
  return (
    <>
    <form id="admin-product-editor-form" className="admin-product-form" data-product-type={form.productType} noValidate onSubmit={submit}>
      {error && <div className="admin-product-form-error" role="alert">{error}</div>}

      <nav className="admin-product-section-nav" aria-label="Product form sections">
        <span className="admin-product-section-nav-title">FORM SECTIONS</span>
        <div className="admin-product-section-nav-links">
          <a href="#admin-product-panel-basic">Product details</a>
          <a href="#admin-product-panel-media">Images</a>
          <a href={form.productType === 'simple' ? '#admin-product-panel-pricing' : '#admin-product-panel-variations'}>{form.productType === 'simple' ? 'Pricing & stock' : 'Variants'}</a>
          <button type="button" onClick={() => {
            const settings = document.getElementById('admin-product-data-settings')
            if (settings instanceof HTMLDetailsElement) settings.open = true
            setActiveDataTab('shipping')
            document.getElementById('admin-product-panel-advanced')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}>Shipping &amp; settings</button>
        </div>
        <span className="admin-product-required-legend"><abbr title="Required">*</abbr> Required <span>·</span> Other fields are optional</span>
      </nav>

      <section id="admin-product-panel-basic" aria-labelledby="product-core-heading" data-editor-panel="basic">
      <section className="admin-product-type-selector" aria-labelledby="admin-product-type-title">
        <div><span className="admin-product-step">PRODUCT SETUP</span><h2 id="admin-product-type-title">Choose how customers buy this product</h2></div>
        <div className="admin-product-type-toggle" role="group" aria-label="Product type">
          <button type="button" className={form.productType === 'simple' ? 'is-selected' : ''} aria-pressed={form.productType === 'simple'} onClick={() => setForm((current) => ({ ...current, productType: 'simple' }))}>
            <strong>Simple product</strong><span>One price and one stock quantity</span>
          </button>
          <button type="button" className={form.productType === 'variable' ? 'is-selected' : ''} aria-pressed={form.productType === 'variable'} onClick={() => setForm((current) => ({ ...current, productType: 'variable' }))}>
            <strong>Product with variations</strong><span>Size, color, pack, storage and more</span>
          </button>
        </div>
        {form.productType === 'simple' && <button type="button" className="admin-product-add-variations-link" onClick={() => setForm((current) => ({ ...current, productType: 'variable' }))}>＋ Add Product Variations (Size / Color / Options)</button>}
      </section>

      <div className="admin-product-builder-layout">
        <div className="admin-product-primary-column">
          <section className="admin-product-builder-card" data-editor-panel="basic">
            <header><span className="admin-product-step">01 · CORE DETAILS</span><h2 id="product-core-heading">Product information</h2><p>Start with the product name, description, category and attributes.</p></header>
            <div className="admin-product-form-section-heading"><h3>Product identity</h3><span>Name, URL and customer-facing description</span></div>
            <div className="admin-product-form-grid">
              <label className="admin-product-field admin-product-field-wide"><span>Product name <abbr title="Required">*</abbr></span><input name="name" required minLength="2" maxLength="160" aria-invalid={fieldErrors.name ? 'true' : undefined} aria-describedby={fieldErrors.name ? 'product-name-error' : undefined} value={form.name} onChange={(event) => updateProductName(event.target.value)} />{fieldErrors.name && <small id="product-name-error" className="admin-product-inline-error" role="alert">{fieldErrors.name}</small>}</label>
              <div className="admin-product-field admin-product-field-wide">
                <span>Product URL slug <abbr title="Required">*</abbr></span>
                <div className="admin-product-slug-row">
                  <input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength="180" aria-invalid={fieldErrors.slug ? 'true' : undefined} aria-describedby={fieldErrors.slug ? 'product-slug-error' : undefined} value={form.slug} onChange={(event) => { setSlugManuallyEdited(true); setFieldErrors((current) => ({ ...current, slug: '' })); setForm((current) => ({ ...current, slug: event.target.value })) }} />
                  <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setForm((current) => ({ ...current, slug: makeSlug(current.name) })); setSlugManuallyEdited(true) }}>Regenerate from name</button>
                </div>
                <small>Auto-generated from the product name until you edit it. Slugs must be unique.</small>
                {fieldErrors.slug && <small className="admin-product-inline-error" role="alert">{fieldErrors.slug}</small>}
              </div>
              <label className="admin-product-field"><span>Brand / subtitle</span><input name="brand" maxLength="120" value={form.brand || ''} onChange={(event) => setForm((current) => ({ ...current, brand: event.target.value }))} placeholder="Brand name" /></label>
              <label className="admin-product-field"><span>Short description</span><input name="shortDescription" maxLength="500" value={form.shortDescription} onChange={updateField} placeholder="A concise product summary" /></label>
              <label className="admin-product-field admin-product-field-wide"><span>Product description <abbr title="Required">*</abbr></span><textarea name="description" required minLength="10" maxLength="12000" rows="5" aria-invalid={fieldErrors.description ? 'true' : undefined} aria-describedby={fieldErrors.description ? 'product-description-error' : undefined} value={form.description} onChange={updateField} />{fieldErrors.description && <small id="product-description-error" className="admin-product-inline-error" role="alert">{fieldErrors.description}</small>}</label>
            </div>
            <div className="admin-product-form-section-heading"><h3>Categories &amp; attributes</h3><span>Organize and describe this product</span></div>
            <div className="admin-product-form-grid admin-product-category-fields">
              <label className="admin-product-field"><span>Primary category</span><select name="categoryId" value={form.categoryId} onChange={(event) => {
                const categoryId = event.target.value
                if (categoryId && !selectedProductCategoryIds.has(categoryId) && selectedProductCategoryIds.size >= 20) {
                  setError('Select no more than 20 product categories.')
                  return
                }
                setForm((current) => ({ ...current, categoryId, categoryIds: categoryId ? [...new Set([...current.categoryIds, categoryId])] : current.categoryIds }))
              }}><option value="">No category</option>{orderedCategories.map((category) => <option key={category.id} value={category.id}>{`${'— '.repeat(category.depth)}${category.name}`}</option>)}</select></label>
              {showFssaiLicense && <label className="admin-product-field"><span>FSSAI license</span><input name="fssaiLicense" value={form.fssaiLicense || ''} onChange={updateField} aria-invalid={complianceErrors.fssaiLicense ? 'true' : undefined} aria-describedby={complianceErrors.fssaiLicense ? 'product-fssai-error' : undefined} placeholder="14-digit license number" />{complianceErrors.fssaiLicense && <small id="product-fssai-error" className="admin-product-inline-error" role="alert">{complianceErrors.fssaiLicense}</small>}</label>}
              {showCosmeticLicense && <label className="admin-product-field"><span>Cosmetics license</span><input name="cosmeticLicense" value={form.cosmeticLicense || ''} onChange={updateField} aria-invalid={complianceErrors.cosmeticLicense ? 'true' : undefined} aria-describedby={complianceErrors.cosmeticLicense ? 'product-cosmetic-license-error' : undefined} placeholder="Letters and numbers only" />{complianceErrors.cosmeticLicense && <small id="product-cosmetic-license-error" className="admin-product-inline-error" role="alert">{complianceErrors.cosmeticLicense}</small>}</label>}
              {showBisRegistration && <label className="admin-product-field"><span>BIS registration</span><input name="bisRegistration" value={form.bisRegistration || ''} onChange={updateField} aria-invalid={complianceErrors.bisRegistration ? 'true' : undefined} aria-describedby={complianceErrors.bisRegistration ? 'product-bis-error' : undefined} placeholder="R-12345678" />{complianceErrors.bisRegistration && <small id="product-bis-error" className="admin-product-inline-error" role="alert">{complianceErrors.bisRegistration}</small>}</label>}
              <fieldset className="admin-product-category-checklist">
                <legend>Product categories</legend>
                <input className="admin-product-taxonomy-search" type="search" value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} placeholder="Search category hierarchy" aria-label="Search product categories" />
                {visibleCategories.map((category) => <label key={category.id} style={{ '--category-depth': category.depth }}>
                  <input type="checkbox" checked={selectedProductCategoryIds.has(category.id)} onChange={(event) => toggleProductCategory(category.id, event.target.checked)} />
                  <span>{category.name}<small>{categoryPath(category, categoriesById)}</small></span>
                </label>)}
                {!visibleCategories.length && <p className="admin-product-taxonomy-empty">{categories.length ? 'No categories match this search.' : 'Create categories before assigning them to a product.'}</p>}
              </fieldset>
              <fieldset className="admin-product-category-checklist admin-product-global-attribute-picker">
                <legend>Global attributes</legend>
                <p className="admin-product-taxonomy-help">Choose attributes and their predefined values. These are saved with this product and can be used across your catalog.</p>
                {attributeError && <p className="admin-product-taxonomy-error" role="alert">{attributeError}</p>}
                {attributeLibrary.length ? <div className="admin-product-global-attribute-list">
                  {attributeLibrary.map((attribute) => {
                    const selectedAttribute = form.variationAttributes.find((item) => item.name.toLowerCase() === attribute.name.toLowerCase())
                    const selectedValues = splitAttributeValues(selectedAttribute?.values)
                    const variationLocked = Boolean(selectedAttribute?.variation)
                    return <section className="admin-product-global-attribute" key={attribute.id}>
                      <label className="admin-product-global-attribute-name">
                        <input type="checkbox" checked={Boolean(selectedAttribute)} disabled={variationLocked} onChange={(event) => toggleGlobalAttribute(attribute, event.target.checked)} />
                        <strong>{attribute.name}</strong><span>{(attribute.terms || []).length} values</span>
                      </label>
                      {selectedAttribute && <div className="admin-product-global-attribute-values">
                        {variationLocked && <small>This attribute defines product variations. Manage it in the Variations tab.</small>}
                        {(attribute.terms || []).length ? (attribute.terms || []).map((term) => <label key={term.id}>
                          <input type="checkbox" checked={selectedValues.includes(term.name)} disabled={variationLocked} onChange={(event) => updateGlobalAttributeTerms(attribute.name, term.name, event.target.checked)} />
                          <span>{term.name}</span>
                        </label>) : <small>No predefined values yet. Add terms from the Attributes page.</small>}
                      </div>}
                    </section>
                  })}
                </div> : <p className="admin-product-taxonomy-empty">{attributeError ? 'Global attributes are unavailable until the request succeeds.' : 'No global attributes yet.'}</p>}
                <button type="button" className="admin-product-taxonomy-link" onClick={() => navigateFromForm('/admin/attributes')}>Manage global attributes</button>
              </fieldset>
            </div>
          </section>
        </div>
      </div>
      </section>

      <section id="admin-product-panel-media" aria-labelledby="product-media-heading" data-editor-panel="media">
      <div className="admin-product-builder-layout">
        <div className="admin-product-primary-column">
          <section className="admin-product-builder-card">
            <header><span className="admin-product-step">02 · MEDIA GALLERY</span><h2 id="product-media-heading">Product images</h2><p>Add the main image and supporting gallery images.</p></header>
            <section className="admin-product-media-field" role="group" aria-labelledby="product-cover-media-title" aria-describedby={fieldErrors.image ? 'product-image-error' : undefined}>
              <div className="admin-product-media-heading"><h3 id="product-cover-media-title">Cover image <abbr title="Required">*</abbr></h3><p>Upload a new image or continue using a URL or site path.</p></div>
              {mediaReadiness.status === 'loading' && <p className="admin-product-media-notice" role="status">Checking upload storage…</p>}
              {mediaReadiness.status === 'unavailable' && <p className="admin-product-media-notice is-error" role="alert">Durable media storage is unavailable. New file uploads are disabled; existing images and URL-based image entry remain available.</p>}
              {mediaReadiness.status === 'local' && <p className="admin-product-media-notice is-error" role="alert">Local filesystem storage is active. Uploaded media may be lost when the server is replaced and is not shared across instances.</p>}
              {mediaReadiness.status === 'error' && <p className="admin-product-media-notice is-error" role="alert">Upload storage readiness could not be checked. URL-based image entry remains available.</p>}
              <ThumbnailUploader value={form.image} onChange={(image) => {
                setFieldErrors((current) => ({ ...current, image: '' }))
                setForm((current) => ({ ...current, image }))
              }} disabled={saving} limit={mediaReadiness.limits?.image} />
              {fieldErrors.image && <p id="product-image-error" className="admin-product-inline-error" role="alert">{fieldErrors.image}</p>}
              <label className="admin-product-field"><span>Gallery image URLs (comma separated)</span><input aria-invalid={galleryLimitError || fieldErrors.gallery ? 'true' : undefined} aria-describedby={galleryLimitNotice ? 'product-gallery-error' : undefined} value={form.galleryText} onChange={(event) => {
                const nextCount = event.target.value.split(',').map((value) => value.trim()).filter(Boolean).length
                if (nextCount > MAX_GALLERY_IMAGES) {
                  setFieldErrors((current) => ({ ...current, gallery: `A product can have up to ${MAX_GALLERY_IMAGES} gallery images. Remove an image before adding another.` }))
                  return
                }
                setFieldErrors((current) => ({ ...current, gallery: '' }))
                setForm((current) => ({ ...current, galleryText: event.target.value }))
              }} placeholder="https://…, /images/alternate.webp" /><small>Up to 20 gallery images.</small>
                {galleryLimitNotice && <small id="product-gallery-error" className={galleryLimitError || fieldErrors.gallery ? 'admin-product-inline-error' : 'admin-product-inline-note'} role={galleryLimitError || fieldErrors.gallery ? 'alert' : 'status'}>{galleryLimitNotice}</small>}
              </label>
              {form.galleryText.split(',').map((url) => url.trim()).filter(Boolean).map((url, index, gallery) => (
                <div className="admin-product-gallery-item" key={`${url}-${index}`}>
                  {allowRemoteGalleryPreviews || url.startsWith('blob:')
                    ? <img src={url} alt={`Gallery image ${index + 1}`} loading="lazy" decoding="async" />
                    : <span className="admin-product-form-qa-remote-image-blocked">Remote image preview disabled in QA</span>}
                  <span title={url}>{url}</span>
                  <div className="admin-product-gallery-controls">
                    <button type="button" aria-label={`Move gallery image ${index + 1} up`} disabled={index === 0} onClick={() => moveGalleryImage(index, -1)}>↑</button>
                    <button type="button" aria-label={`Move gallery image ${index + 1} down`} disabled={index === gallery.length - 1} onClick={() => moveGalleryImage(index, 1)}>↓</button>
                    <button type="button" className="is-remove" aria-label={`Remove gallery image ${index + 1}`} onClick={() => removeGalleryImage(index, gallery)}>Remove</button>
                  </div>
                </div>
              ))}
              {mediaReadiness.uploadAvailable && mediaReadiness.limits && <MediaUploader kind="image" multiple maxFiles={Math.max(1, MAX_GALLERY_IMAGES - galleryImageCount)} limit={mediaReadiness.limits.image} disabled={saving || galleryImageCount >= MAX_GALLERY_IMAGES || !mediaReadiness.uploadAvailable} onUploaded={(uploaded) => {
                if (galleryImageCount >= MAX_GALLERY_IMAGES) return
                setFieldErrors((current) => ({ ...current, gallery: '' }))
                setForm((current) => {
                  const gallery = current.galleryText.split(',').map((value) => value.trim()).filter(Boolean)
                  if (gallery.length >= MAX_GALLERY_IMAGES || gallery.includes(uploaded.url)) return current
                  return { ...current, galleryText: [...gallery, uploaded.url].join(', ') }
                })
              }} />}
            </section>
          </section>
        </div>
      </div>
      </section>

      <section id="admin-product-panel-pricing" aria-labelledby="product-pricing-heading" data-editor-panel="pricing">
      <div className="admin-product-builder-layout">
        <div className="admin-product-primary-column">
          <section className="admin-product-builder-card admin-product-pricing-card">
            <header><span className="admin-product-step">03 · PRICING &amp; INVENTORY</span><h2 id="product-pricing-heading">Product pricing</h2><p>Set the price and available quantity for a simple product.</p></header>
            {form.productType === 'simple' ? (
              <>
                <div className="admin-product-form-grid">
                  <label className="admin-product-field">
                    <span>MRP (Maximum Retail Price in ₹) <em>Recommended</em></span>
                    <input name="originalPrice" type="number" min="0" max="99999999.99" step="0.01" aria-invalid={fieldErrors.originalPrice ? 'true' : undefined} value={form.originalPrice} onChange={updateField} placeholder="1999.00" aria-describedby={`product-mrp-help${fieldErrors.originalPrice ? ' product-mrp-error' : ''}`} />
                    <small id="product-mrp-help">Maximum Retail Price inclusive of all taxes (shown crossed-out on storefront, e.g., ₹1,999).</small>
                    {fieldErrors.originalPrice && <small id="product-mrp-error" className="admin-product-inline-error" role="alert">{fieldErrors.originalPrice}</small>}
                  </label>
                  <label className="admin-product-field">
                    <span>Selling Price (UVS Prime Deal Price in ₹) <abbr title="Required">*</abbr></span>
                    <input name="price" type="number" required min="0" max="99999999.99" step="0.01" aria-invalid={fieldErrors.price ? 'true' : undefined} aria-describedby={fieldErrors.price ? 'product-price-error' : undefined} value={form.price} onChange={updateField} placeholder="1299.00" />
                    <small>Final price the customer pays (e.g., ₹1,299).</small>
                    {fieldErrors.price && <small id="product-price-error" className="admin-product-inline-error" role="alert">{fieldErrors.price}</small>}
                  </label>
                </div>
                <div className="admin-product-discount-tools">
                  <label>Set selling price by discount % <span className="admin-product-discount-input"><input type="number" min="0" max="100" step="0.01" value={discountHelper} onChange={(event) => updateDiscountHelper(event.target.value)} placeholder="20" /><span>%</span></span></label>
                  <small>Offer percentage is always calculated from the current MRP and selling price. Editing the selling price clears this helper.</small>
                  {form.originalPrice && form.price && Number(form.price) > Number(form.originalPrice) && <p className="admin-product-validation-warning" role="alert">Selling price cannot be higher than MRP (Maximum Retail Price).</p>}
                  {discount > 0 && <p className="admin-product-savings-badge" role="status">🔥 {formatDiscountPercent(discount)}% OFF — Customer saves {currency(Number(previewMrp) - Number(previewPrice))} on MRP</p>}
                </div>
              </>
            ) : (
              <p className="admin-product-inline-note">MRP and selling price are set separately for every variation below. The product listing price is derived from its active variations.</p>
            )}
          </section>
          {form.productType === 'simple' && <section className="admin-product-builder-card admin-product-inventory-card">
            <header><span className="admin-product-step">INVENTORY</span><h2>Stock summary</h2></header>
            {form.productType === 'simple'
              ? <label className="admin-product-field"><span>Stock quantity <abbr title="Required">*</abbr></span><input name="stock" type="number" required min="0" max="2147483647" step="1" aria-invalid={fieldErrors.stock ? 'true' : undefined} aria-describedby={fieldErrors.stock ? 'product-stock-error' : undefined} value={form.stock} onChange={updateField} />{fieldErrors.stock && <small id="product-stock-error" className="admin-product-inline-error" role="alert">{fieldErrors.stock}</small>}</label>
              : <p>Stock is automatically summed from active variations.</p>}
            <strong className={totalStock <= 5 ? 'is-low' : ''}>{totalStock.toLocaleString('en-IN')} <small>units</small></strong>
            <span className={`admin-product-inventory-status${totalStock <= 5 ? ' is-low' : ''}`}>{totalStock <= 5 ? 'Low stock · replenish soon' : 'Stock level is healthy'}</span>
          </section>}
        </div>
      </div>
      </section>

      <section id="admin-product-panel-variations" aria-labelledby="variation-attributes-title" data-editor-panel="variations">
      <div className="admin-product-builder-layout">
        <div className="admin-product-primary-column">
          {form.productType === 'variable' ? <section id="admin-product-variations-section" className="admin-product-builder-card admin-variation-editor" aria-labelledby="variation-attributes-title">
            <header><span className="admin-product-step">03 · OPTIONS &amp; PRICING</span><h2 id="variation-attributes-title">Options and variant matrix</h2><p>Add options such as size or colour, then set the SKU, price and stock for each combination below.</p></header>
            {attributeError && <p className="admin-product-form-error" role="alert">{attributeError}</p>}
            <div className="admin-variation-actions">
              <label className="admin-product-field"><span>Reuse a saved attribute</span><select value={selectedLibraryAttribute} onChange={(event) => setSelectedLibraryAttribute(event.target.value)}><option value="">Choose attribute…</option>{attributeLibrary.map((attribute) => <option key={attribute.id} value={attribute.id}>{attribute.name}</option>)}</select></label>
              <button type="button" className="admin-product-button admin-product-button-muted" disabled={!selectedLibraryAttribute} onClick={() => {
                const attribute = attributeLibrary.find((item) => item.id === selectedLibraryAttribute)
                if (attribute) addGlobalAttribute(attribute)
              }}>Use saved attribute</button>
            </div>
            {(form.variationAttributes || []).map((attribute, index) => <div className="admin-variation-attribute" key={`attribute-${index}`}>
              <label className="admin-product-field"><span>Option name</span><input aria-invalid={fieldErrors[`attribute-name-${index}`] ? 'true' : undefined} aria-describedby={fieldErrors[`attribute-name-${index}`] ? `attribute-name-error-${index}` : undefined} value={attribute.name} maxLength="80" onChange={(event) => updateAttribute(index, 'name', event.target.value)} placeholder="Custom option" />{fieldErrors[`attribute-name-${index}`] && <small id={`attribute-name-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`attribute-name-${index}`]}</small>}</label>
              {attributeLibrary.find((item) => item.name.toLowerCase() === attribute.name.toLowerCase()) ? <div className="admin-product-term-pills">{(attributeLibrary.find((item) => item.name.toLowerCase() === attribute.name.toLowerCase()).terms || []).map((term) => {
                const chosen = splitAttributeValues(attribute.values)
                return <label key={term.id}><input type="checkbox" aria-invalid={fieldErrors[`attribute-values-${index}`] ? 'true' : undefined} aria-describedby={fieldErrors[`attribute-values-${index}`] ? `attribute-values-error-${index}` : undefined} checked={chosen.includes(term.name)} onChange={(event) => setAttributeTerms(index, event.target.checked ? [...chosen, term.name] : chosen.filter((value) => value !== term.name))} /><span>{term.name}</span></label>
              })}</div> : <label className="admin-product-field"><span>Value(s) (comma or | separated)</span><input aria-invalid={fieldErrors[`attribute-values-${index}`] ? 'true' : undefined} aria-describedby={fieldErrors[`attribute-values-${index}`] ? `attribute-values-error-${index}` : undefined} value={attribute.values} onChange={(event) => updateAttribute(index, 'values', event.target.value)} placeholder="Enter option values" />{fieldErrors[`attribute-values-${index}`] && <small id={`attribute-values-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`attribute-values-${index}`]}</small>}</label>}
              {attributeLibrary.some((item) => item.name.toLowerCase() === attribute.name.toLowerCase()) && fieldErrors[`attribute-values-${index}`] && <small id={`attribute-values-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`attribute-values-${index}`]}</small>}
              <label className="admin-variation-define"><input type="checkbox" checked={attribute.visibleOnProductPage !== false} onChange={(event) => updateAttribute(index, 'visibleOnProductPage', event.target.checked)} /> Visible on product page</label>
              <label className="admin-variation-define"><input type="checkbox" checked={attribute.variation} onChange={(event) => updateAttribute(index, 'variation', event.target.checked)} /> Defines variations</label>
              <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => saveAttributeForReuse(index)}>Save for reuse</button>
              <button type="button" className="admin-product-button admin-product-button-muted is-danger" onClick={() => setForm((current) => ({ ...current, variationAttributes: current.variationAttributes.filter((_, row) => row !== index) }))}>Remove</button>
            </div>)}
            <div className="admin-variation-actions">
              <button type="button" className="admin-product-button admin-product-button-muted" disabled={form.variationAttributes.length >= MAX_VARIATION_ATTRIBUTES} onClick={() => setForm((current) => ({ ...current, variationAttributes: [...current.variationAttributes, { name: '', values: '', variation: true }] }))}>＋ Add custom option</button>
              {form.variationAttributes.length >= MAX_VARIATION_ATTRIBUTES && <small className="admin-product-inline-note">A product can have up to {MAX_VARIATION_ATTRIBUTES} attributes.</small>}
              <button type="button" className="admin-product-button admin-product-button-primary" onClick={() => addMissingVariations()}>Generate variations</button>
              <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => addMissingVariations(true)}>Add one combination</button>
            </div>
            <p className="admin-variation-count" role="status">{(form.variants || []).length} variants · generation limit 100 combinations</p>
            <div className="admin-variation-bulk">
              <label>Bulk MRP (₹)<input aria-label="Bulk variation MRP" type="number" min="0" max="99999999.99" step="0.01" value={bulkValues.originalPrice} onChange={(event) => setBulkValues((current) => ({ ...current, originalPrice: event.target.value }))} /></label>
              <label>Bulk selling price (₹)<input aria-label="Bulk variation selling price" type="number" min="0" max="99999999.99" step="0.01" value={bulkValues.price} onChange={(event) => setBulkValues((current) => ({ ...current, price: event.target.value }))} /></label>
              <label>Bulk stock quantity<input aria-label="Bulk variation stock quantity" type="number" min="0" max="2147483647" step="1" value={bulkValues.stock} onChange={(event) => setBulkValues((current) => ({ ...current, stock: event.target.value }))} /></label>
              <button type="button" className="admin-product-button admin-product-button-primary" disabled={!form.variants.length} onClick={applyBulkValues}>Apply to all variations</button>
            </div>
            {(form.variants || []).length > 0 ? <div className="admin-variation-matrix-wrap">
              <table className="admin-variation-matrix">
                <thead><tr><th scope="col">Combination</th><th scope="col">SKU <abbr title="Required">*</abbr></th><th scope="col">MRP (₹)</th><th scope="col">Price (₹) <abbr title="Required">*</abbr></th><th scope="col">Stock <abbr title="Required">*</abbr></th><th scope="col">Active</th><th scope="col"><span className="admin-product-sr-only">Actions</span></th></tr></thead>
                <tbody>{(form.variants || []).map((variant, index) => {
                  const variantImageId = variant.id || variationCombinationKey(variant.attributes || {})
                  const variantDiscount = discountPercent(variant.originalPrice, variant.price)
                  return <Fragment key={variantImageId}>
                    <tr>
                      <th scope="row">{Object.entries(variant.attributes || {}).map(([name, value]) => `${name}: ${value}`).join(' / ') || `Variation ${index + 1}`}{fieldErrors[`variant-combination-${index}`] && <small id={`variant-combination-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`variant-combination-${index}`]}</small>}</th>
                      <td><input aria-label={`SKU for variation ${index + 1}`} aria-invalid={fieldErrors[`SKU for variation ${index + 1}`] ? 'true' : undefined} aria-describedby={fieldErrors[`SKU for variation ${index + 1}`] ? `variant-sku-error-${index}` : undefined} required value={variant.sku} maxLength="80" onChange={(event) => updateVariant(index, 'sku', event.target.value)} />{fieldErrors[`SKU for variation ${index + 1}`] && <small id={`variant-sku-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`SKU for variation ${index + 1}`]}</small>}</td>
                      <td><input aria-label={`MRP for variation ${index + 1}`} aria-invalid={fieldErrors[`MRP for variation ${index + 1}`] ? 'true' : undefined} aria-describedby={fieldErrors[`MRP for variation ${index + 1}`] ? `variant-mrp-error-${index}` : undefined} type="number" min="0" max="99999999.99" step="0.01" value={variant.originalPrice} onChange={(event) => updateVariant(index, 'originalPrice', event.target.value)} />{fieldErrors[`MRP for variation ${index + 1}`] && <small id={`variant-mrp-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`MRP for variation ${index + 1}`]}</small>}</td>
                      <td><input aria-label={`Selling price for variation ${index + 1}`} aria-invalid={fieldErrors[`Selling price for variation ${index + 1}`] ? 'true' : undefined} aria-describedby={fieldErrors[`Selling price for variation ${index + 1}`] ? `variant-price-error-${index}` : undefined} required type="number" min="0" max="99999999.99" step="0.01" value={variant.price} onChange={(event) => updateVariant(index, 'price', event.target.value)} />
                        {fieldErrors[`Selling price for variation ${index + 1}`] && <small id={`variant-price-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`Selling price for variation ${index + 1}`]}</small>}
                        {variantDiscount > 0 && <small className="admin-product-savings-badge">{formatDiscountPercent(variantDiscount)}% OFF</small>}
                      </td>
                      <td><input aria-label={`Stock quantity for variation ${index + 1}`} aria-invalid={fieldErrors[`Stock quantity for variation ${index + 1}`] ? 'true' : undefined} aria-describedby={fieldErrors[`Stock quantity for variation ${index + 1}`] ? `variant-stock-error-${index}` : undefined} required type="number" min="0" max="2147483647" step="1" value={variant.stock} onChange={(event) => updateVariant(index, 'stock', event.target.value)} />{fieldErrors[`Stock quantity for variation ${index + 1}`] && <small id={`variant-stock-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`Stock quantity for variation ${index + 1}`]}</small>}</td>
                      <td><input aria-label={`Active variation ${index + 1}`} type="checkbox" checked={variant.isActive} onChange={(event) => updateVariant(index, 'isActive', event.target.checked)} /></td>
                      <td><button type="button" className="admin-product-button admin-product-button-muted is-danger" onClick={() => setForm((current) => ({ ...current, variants: current.variants.filter((_, row) => row !== index) }))}>Remove</button></td>
                    </tr>
                    <tr className="admin-variation-matrix-details">
                      <td colSpan="7"><details className="admin-variation-extra">
                        <summary>Image, description &amp; shipping details</summary>
                        <div className="admin-product-form-grid">
                          <div className="admin-product-field admin-product-field-wide"><ThumbnailUploader value={variant.image} onChange={(image) => updateVariant(index, 'image', image)} disabled={saving} limit={mediaReadiness.limits?.image} /></div>
                          <label className="admin-product-field admin-product-field-wide"><span>Variation description</span><textarea maxLength="5000" rows="3" value={variant.description || ''} onChange={(event) => updateVariant(index, 'description', event.target.value)} /></label>
                          <label className="admin-product-field"><span>Weight</span><input type="number" min="0" step="0.001" value={variant.weight} onChange={(event) => updateVariant(index, 'weight', event.target.value)} /></label>
                          <label className="admin-product-field"><span>Length</span><input type="number" min="0" step="0.01" value={variant.length} onChange={(event) => updateVariant(index, 'length', event.target.value)} /></label>
                          <label className="admin-product-field"><span>Width</span><input type="number" min="0" step="0.01" value={variant.breadth} onChange={(event) => updateVariant(index, 'breadth', event.target.value)} /></label>
                          <label className="admin-product-field"><span>Height</span><input type="number" min="0" step="0.01" value={variant.height} onChange={(event) => updateVariant(index, 'height', event.target.value)} /></label>
                          <label className="admin-product-field admin-product-field-wide"><span>Variant gallery URLs</span><input value={variant.galleryText || ''} onChange={(event) => updateVariant(index, 'galleryText', event.target.value)} /></label>
                          <label className="admin-variation-default"><input type="radio" name="defaultPreviewVariant" checked={defaultPreviewVariant === variantImageId || (!defaultPreviewVariant && index === 0)} onChange={() => setDefaultPreviewVariant(variantImageId)} /> Preview as default</label>
                        </div>
                      </details></td>
                    </tr>
                  </Fragment>
                })}</tbody>
              </table>
            </div> : <div className="admin-variation-empty-state"><strong>No variants yet</strong><p>Add an option and its values, then generate combinations to build the pricing and stock matrix.</p></div>}
          </section> : <section className="admin-product-builder-card admin-product-simple-options"><header><span className="admin-product-step">03 · OPTIONS</span><h2>Does this product have options?</h2><p>Choose a variable product to add options such as size or colour with per-variant pricing and stock.</p></header><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setForm((current) => ({ ...current, productType: 'variable' }))}>＋ Add options and variants</button></section>}
        </div>
      </div>
      </section>

      <div id="admin-product-panel-advanced" className="admin-product-builder-layout admin-product-advanced-layout">
        <div className="admin-product-primary-column">
          <details id="admin-product-data-settings" className="admin-product-advanced-options">
            <summary>Advanced options <span>Badges, SEO and additional product settings</span></summary>
            <section className="admin-product-builder-card admin-product-data-card" aria-labelledby="product-data-heading">
            <header className="admin-product-data-heading">
              <div><span className="admin-product-step">PRODUCT DATA</span><h2 id="product-data-heading">Product data — {form.productType === 'simple' ? 'Simple product' : 'Variable product'}</h2></div>
              <div className="admin-product-data-type">
                <label><span className="admin-product-sr-only">Product type</span><select value={form.productType} onChange={(event) => setForm((current) => ({ ...current, productType: event.target.value }))}><option value="simple">Simple product</option><option value="variable">Variable product</option></select></label>
                <label><input type="checkbox" name="virtual" checked={form.commerceMetadata.virtual} onChange={updateMetadata} /> Virtual</label>
                <label><input type="checkbox" name="downloadable" checked={form.commerceMetadata.downloadable} onChange={updateMetadata} /> Downloadable</label>
              </div>
            </header>
            <div className="admin-product-data-layout">
              <nav className="admin-product-data-tabs" aria-label="Product data sections">
                {PRODUCT_DATA_TABS.filter(([key]) => key !== 'variations' || form.productType === 'variable').map(([key, label]) => <button type="button" key={key} className={activeDataTab === key ? 'is-active' : ''} aria-current={activeDataTab === key ? 'page' : undefined} onClick={() => {
                  if (key === 'attributes' || key === 'variations') {
                    document.getElementById(`admin-product-${key}-section`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    setActiveDataTab(key)
                  } else setActiveDataTab(key)
                }}>{label}</button>)}
              </nav>
              <div className="admin-product-data-panel">
                {activeDataTab === 'general' && <div className="admin-product-form-grid">
                  <label className="admin-product-field"><span>Tax status</span><select name="taxStatus" value={form.commerceMetadata.taxStatus} onChange={updateMetadata}><option value="taxable">Taxable</option><option value="none">None</option></select></label>
                  <label className="admin-product-field"><span>GST rate / tax class</span><select name="gstRate" value={form.gstRate} onChange={updateField}><option value="">Not configured</option>{[0, 5, 12, 18, 28].map((rate) => <option value={rate} key={rate}>{rate}%</option>)}</select></label>
                  <fieldset className="admin-product-trust-settings admin-product-field-wide"><legend>Custom trust badges</legend>
                    <label className="admin-product-field"><span>Return / replacement policy</span><select name="returnPolicy" value={form.commerceMetadata.returnPolicy} onChange={updateMetadata}>
                      {RETURN_POLICY_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                      {['7_day_return', '7_day_replacement', '10_day_return_replacement'].includes(form.commerceMetadata.returnPolicy) && <option value={form.commerceMetadata.returnPolicy}>{form.commerceMetadata.returnPolicy.replaceAll('_', ' ')}</option>}
                    </select></label>
                    <label className="admin-product-field"><span>Return policy pop-up details</span><textarea name="returnPolicyDesc" maxLength="4000" rows="3" value={form.commerceMetadata.returnPolicyDesc} onChange={updateMetadata} /></label>
                    <label className="admin-product-field"><span>Warranty policy</span><select name="warrantyPolicy" value={form.commerceMetadata.warrantyPolicy} onChange={updateMetadata}>{WARRANTY_POLICY_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}{form.commerceMetadata.warrantyPolicy === 'brand_warranty' && <option value="brand_warranty">Brand Warranty</option>}</select></label>
                    <label className="admin-product-field"><span>Warranty policy pop-up details</span><textarea name="warrantyPolicyDesc" maxLength="4000" rows="3" value={form.commerceMetadata.warrantyPolicyDesc} onChange={updateMetadata} /></label>
                    <label><input type="checkbox" name="showSecureBadge" checked={form.commerceMetadata.showSecureBadge !== 'no' && form.commerceMetadata.showSecureBadge !== false} onChange={updateMetadata} /> Show “Secure Transaction” badge</label>
                    <label><input type="checkbox" checked={!form.commerceMetadata.isReturnable} onChange={(event) => setForm((current) => ({ ...current, commerceMetadata: { ...current.commerceMetadata, isReturnable: !event.target.checked } }))} /> Non-returnable product (cannot be returned)</label>
                  </fieldset>
                </div>}
                {activeDataTab === 'inventory' && <div className="admin-product-form-grid">
                  <label className="admin-product-field"><span>SKU</span><input name="sku" maxLength="80" value={form.commerceMetadata.sku} onChange={updateMetadata} /></label>
                  <label className="admin-product-field"><span>GTIN, UPC, EAN, or ISBN</span><input name="gtin" maxLength="32" value={form.commerceMetadata.gtin} onChange={updateMetadata} /></label>
                  <label className="admin-product-field admin-product-field-wide"><span>SKU prefix / variant code</span><input name="skuPrefix" maxLength="40" value={form.skuPrefix} onChange={updateField} /></label>
                  <label><input type="checkbox" name="manageStock" checked={form.commerceMetadata.manageStock} onChange={updateMetadata} /> Track stock quantity for this product</label>
                  <label className="admin-product-field"><span>Stock status</span><select name="stockStatus" value={form.commerceMetadata.stockStatus} onChange={updateMetadata}><option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option><option value="on_backorder">On backorder</option></select></label>
                  <label><input type="checkbox" name="soldIndividually" checked={form.commerceMetadata.soldIndividually} onChange={updateMetadata} /> Limit purchases to 1 item per order</label>
                  <label className="admin-product-field"><span>Supplier / Vendor Email</span><input name="supplierEmail" type="email" maxLength="254" placeholder="vendor@supplier.com" value={form.commerceMetadata.supplierEmail} onChange={updateMetadata} /></label>
                </div>}
                {activeDataTab === 'shipping' && <div className="admin-product-form-grid">
                  <label className="admin-product-field"><span>Weight (kg)</span><input name="weight" type="number" min="0" step="0.001" value={form.commerceMetadata.weight ?? ''} onChange={updateMetadata} /></label>
                  {['length', 'width', 'height'].map((dimension) => <label className="admin-product-field" key={dimension}><span>{dimension[0].toUpperCase() + dimension.slice(1)} (cm)</span><input name={`dimensions.${dimension}`} type="number" min="0" step="0.01" value={form.commerceMetadata.dimensions[dimension] ?? ''} onChange={updateMetadata} /></label>)}
                  <label className="admin-product-field"><span>Shipping class</span><input name="shippingClass" maxLength="80" value={form.commerceMetadata.shippingClass} onChange={updateMetadata} /></label>
                  <label><input type="checkbox" name="freeDelivery" checked={form.commerceMetadata.freeDelivery} onChange={updateMetadata} /> This product qualifies for free delivery</label>
                </div>}
                {activeDataTab === 'linked' && <div className="admin-product-form-grid">
                  <label className="admin-product-field"><span>Upsells (product IDs, comma separated)</span><input value={form.commerceMetadata.upsells.join(', ')} onChange={(event) => setForm((current) => ({ ...current, commerceMetadata: { ...current.commerceMetadata, upsells: event.target.value.split(',').map((id) => id.trim()).filter(Boolean) } }))} /></label>
                  <label className="admin-product-field"><span>Cross-sells (product IDs, comma separated)</span><input value={form.commerceMetadata.crossSells.join(', ')} onChange={(event) => setForm((current) => ({ ...current, commerceMetadata: { ...current.commerceMetadata, crossSells: event.target.value.split(',').map((id) => id.trim()).filter(Boolean) } }))} /></label>
                </div>}
                {activeDataTab === 'attributes' && <div className="admin-product-editor-attributes">
                  <p>Add existing store attributes and choose their configured terms for this product.</p>
                  <div className="admin-variation-actions">
                    <label className="admin-product-field"><span>Add existing</span><select value={selectedLibraryAttribute} onChange={(event) => setSelectedLibraryAttribute(event.target.value)}><option value="">Choose attribute…</option>{attributeLibrary.map((attribute) => <option key={attribute.id} value={attribute.id}>{attribute.name}</option>)}</select></label>
                    <button type="button" className="admin-product-button admin-product-button-primary" disabled={!selectedLibraryAttribute} onClick={() => addGlobalAttribute(attributeLibrary.find((item) => item.id === selectedLibraryAttribute))}>Add existing</button>
                    <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => navigateFromForm('/admin/attributes')}>Add new attribute</button>
                  </div>
                  {attributeError && <p className="admin-product-form-error" role="alert">{attributeError}</p>}
                  {form.variationAttributes.map((attribute, index) => {
                    const saved = attributeLibrary.find((item) => item.name.toLowerCase() === attribute.name.toLowerCase())
                    const chosen = splitAttributeValues(attribute.values)
                    return <section className="admin-product-editor-attribute" key={`editor-${index}`} aria-describedby={fieldErrors[`attribute-name-${index}`] ? `editor-attribute-name-error-${index}` : undefined}>
                      <header><strong>{attribute.name || 'Custom attribute'}</strong><button type="button" className="admin-product-button admin-product-button-muted is-danger" onClick={() => setForm((current) => ({ ...current, variationAttributes: current.variationAttributes.filter((_, row) => row !== index) }))}>Remove</button></header>
                      {fieldErrors[`attribute-name-${index}`] && <small id={`editor-attribute-name-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`attribute-name-${index}`]}</small>}
                      {!saved && <label className="admin-product-field"><span>Attribute name</span><input aria-invalid={fieldErrors[`attribute-name-${index}`] ? 'true' : undefined} aria-describedby={fieldErrors[`attribute-name-${index}`] ? `editor-attribute-name-error-${index}` : undefined} value={attribute.name} maxLength="80" onChange={(event) => updateAttribute(index, 'name', event.target.value)} /></label>}
                      {saved ? <><div className="admin-product-attribute-actions"><button type="button" onClick={() => setAttributeTerms(index, (saved.terms || []).map((term) => term.name))}>Select all</button><button type="button" onClick={() => setAttributeTerms(index, [])}>Select none</button></div><div className="admin-product-term-pills">{(saved.terms || []).map((term) => <label key={term.id}><input type="checkbox" aria-invalid={fieldErrors[`attribute-values-${index}`] ? 'true' : undefined} aria-describedby={fieldErrors[`attribute-values-${index}`] ? `editor-attribute-values-error-${index}` : undefined} checked={chosen.includes(term.name)} onChange={(event) => setAttributeTerms(index, event.target.checked ? [...chosen, term.name] : chosen.filter((value) => value !== term.name))} /><span>{term.name}</span></label>)}</div><button type="button" className="admin-product-add-term" onClick={(event) => addNewAttributeTerm(saved, index, event)}>＋ Add new term</button></> : <label className="admin-product-field"><span>Values (comma or | separated)</span><input aria-invalid={fieldErrors[`attribute-values-${index}`] ? 'true' : undefined} aria-describedby={fieldErrors[`attribute-values-${index}`] ? `editor-attribute-values-error-${index}` : undefined} value={attribute.values} onChange={(event) => updateAttribute(index, 'values', event.target.value)} />{fieldErrors[`attribute-values-${index}`] && <small id={`editor-attribute-values-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`attribute-values-${index}`]}</small>}</label>}
                      {saved && fieldErrors[`attribute-values-${index}`] && <small id={`editor-attribute-values-error-${index}`} className="admin-product-inline-error" role="alert">{fieldErrors[`attribute-values-${index}`]}</small>}
                      <label className="admin-variation-define"><input type="checkbox" checked={attribute.visibleOnProductPage !== false} onChange={(event) => updateAttribute(index, 'visibleOnProductPage', event.target.checked)} /> Visible on the product page</label>
                      <label className="admin-variation-define"><input type="checkbox" checked={attribute.variation} onChange={(event) => updateAttribute(index, 'variation', event.target.checked)} /> Used for variations</label>
                    </section>
                  })}
                  <button type="button" className="admin-product-button admin-product-button-muted" disabled={form.variationAttributes.length >= MAX_VARIATION_ATTRIBUTES} onClick={() => setForm((current) => ({ ...current, variationAttributes: [...current.variationAttributes, { name: '', values: '', variation: false, visibleOnProductPage: true }] }))}>＋ Add custom attribute</button>
                  {form.variationAttributes.length >= MAX_VARIATION_ATTRIBUTES && <small className="admin-product-inline-note">A product can have up to {MAX_VARIATION_ATTRIBUTES} attributes.</small>}
                </div>}
                {activeDataTab === 'variations' && <div className="admin-product-data-shortcut"><p>Manage variation combinations, prices, stock and images in the Variations section below.</p><button type="button" onClick={() => document.getElementById('admin-product-variations-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Open variations</button></div>}
                {activeDataTab === 'advanced' && <div className="admin-product-form-grid">
                  <label className="admin-product-field admin-product-field-wide"><span>Purchase note</span><textarea name="purchaseNote" maxLength="2000" rows="3" value={form.commerceMetadata.purchaseNote} onChange={updateMetadata} /></label>
                  <label className="admin-product-field"><span>Menu order</span><input name="menuOrder" type="number" step="1" value={form.commerceMetadata.menuOrder} onChange={updateMetadata} /></label>
                  <label><input type="checkbox" name="enableReviews" checked={form.commerceMetadata.enableReviews} onChange={updateMetadata} /> Enable reviews</label>
                </div>}
              </div>
            </div>
          </section>
          </details>
          <details className="admin-product-advanced-options">
            <summary>Search &amp; SEO labels <span>Optional product discovery fields</span></summary>
            <div className="admin-product-builder-card admin-product-form-grid">
              <div className="admin-product-field admin-product-tags-field">
                <span>Product tags <small>Optional · press Enter or comma to add</small></span>
                <div className="admin-product-tag-entry">
                  <input aria-label="Add product tag" value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ',') {
                      event.preventDefault()
                      addProductTag()
                    }
                  }} onBlur={() => { if (tagInput.trim()) addProductTag() }} placeholder="Add a product tag" />
                  <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => addProductTag()}>Add tag</button>
                </div>
                <div className="admin-product-tag-chips" aria-label="Product tags">
                  {form.tagsText.split(',').map((tag) => tag.trim()).filter(Boolean).map((tag, index) => (
                    <span className="admin-product-tag-chip" key={`${tag}-${index}`}>{tag}<button type="button" className="is-danger" aria-label={`Remove tag ${tag}`} onClick={() => removeProductTag(index)}>×</button></span>
                  ))}
                  {!form.tagsText.trim() && <small>No tags added.</small>}
                </div>
              </div>
              <label className="admin-product-field"><span>SEO title</span><input value={form.seoTitle} maxLength="180" onChange={(event) => setForm((current) => ({ ...current, seoTitle: event.target.value }))} /></label>
              <label className="admin-product-field admin-product-field-wide"><span>SEO description</span><textarea value={form.seoDescription} maxLength="320" rows="2" onChange={(event) => setForm((current) => ({ ...current, seoDescription: event.target.value }))} /></label>
              <label className="admin-product-field"><span>Focus keyword</span><input name="focusKeyword" maxLength="180" value={form.commerceMetadata.focusKeyword} onChange={updateMetadata} placeholder="Primary search phrase" /></label>
            </div>
          </details>
        </div>
      </div>

        <aside className="admin-product-sidebar-column">
          <section className="admin-product-builder-card admin-product-publish-card">
            <header><span className="admin-product-step">PUBLISHING</span><h2>Catalog &amp; visibility</h2></header>
            <label className="admin-product-field"><span>Catalog status</span><select name="status" value={form.status} onChange={updateField}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
            <div className="admin-product-publish-actions">
              <button type="submit" form="admin-product-editor-form" name="productAction" value="draft" className="admin-product-button admin-product-button-muted" disabled={saving || hasComplianceErrors}>Save draft</button>
              <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onPreviewProduct(form.slug)} disabled={!form.slug}>Preview</button>
            </div>
            <details className="admin-product-advanced-options">
              <summary>Advanced options <span>Visibility, badges and merchandising</span></summary>
              <fieldset className="admin-product-flags">
                <legend>Storefront visibility</legend>
                {form.productType === 'simple' && <label><input type="checkbox" checked={form.status === 'published'} onChange={(event) => setForm((current) => ({ ...current, status: event.target.checked ? 'published' : 'draft' }))} /><span>Active / visible</span></label>}
                {['isFeatured', 'isTrending', 'isNewArrival', 'badgeEnabled'].map((name) => {
                  const text = { isFeatured: 'Featured', isTrending: 'Deal / trending', isNewArrival: 'New arrival', badgeEnabled: 'Show product badge' }[name]
                  return <label key={name}><input type="checkbox" name={name} checked={form[name]} onChange={updateField} /><span>{text}</span></label>
                })}
              </fieldset>
              <div className="admin-product-form-grid">
                <label className="admin-product-field"><span>Badge text</span><input name="badge" maxLength="60" value={form.badge} onChange={updateField} placeholder="Optional storefront label" /></label>
                <label className="admin-product-field"><span>Badge style</span><select name="badgeClass" value={form.badgeClass} onChange={updateField}><option value="">Default</option><option value="discount">Discount</option><option value="bestseller">Bestseller</option><option value="new">New</option><option value="top-pick">Top pick</option><option value="trending">Trending</option></select></label>
                <label className="admin-product-field"><span>Rating (0–5)</span><input name="rating" type="number" min="0" max="5" step="0.1" value={form.rating} onChange={updateField} /></label>
                <label className="admin-product-field"><span>Review count</span><input name="reviewCount" type="number" min="0" step="1" value={form.reviewCount} onChange={updateField} /></label>
              </div>
            </details>
          </section>

          <section className="admin-product-builder-card admin-product-store-preview">
            <header><span className="admin-product-step">LIVE STOREFRONT</span><h2>Product card preview</h2><p>Updates as you edit. Preview actions are disabled.</p></header>
            <div className="admin-product-preview-modes" role="group" aria-label="Product preview size">
              {[
                ['desktop', 'Desktop'],
                ['tablet', 'Tablet'],
                ['mobile', 'Mobile'],
              ].map(([mode, label]) => (
                <button key={mode} type="button" className={previewMode === mode ? 'is-selected' : ''} aria-pressed={previewMode === mode} onClick={() => setPreviewMode(mode)}>{label}</button>
              ))}
            </div>
            <div className={`admin-product-preview-viewport is-${previewMode}`} aria-live="polite">
              <div className="storefront admin-product-preview-storefront">
                <div className="product-grid">
                  <ProductCard
                    product={previewProduct}
                    wished={false}
                    previewMode
                    previewOffer={discount > 0 ? {
                      discountPercent: discount,
                      discountLabel: formatDiscountPercent(discount),
                      savings: currency(Number(previewMrp) - Number(previewPrice)),
                    } : null}
                  />
                </div>
              </div>
            </div>
          </section>
        </aside>

      {attributeTermDialog && <div className="admin-product-dialog-backdrop">
        <section ref={attributeTermDialogRef} className="admin-product-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-product-dialog-title" tabIndex="-1">
          <header><span className="admin-product-step">GLOBAL ATTRIBUTE</span><h2 id="admin-product-dialog-title">Add {attributeTermDialog.attribute.name} term</h2><p>The term will be added to the selected attribute and this product.</p></header>
          <label className="admin-product-field"><span>Term name</span><input ref={attributeTermInputRef} value={attributeTermDialog.name} maxLength="120" onChange={(event) => setAttributeTermDialog((current) => ({ ...current, name: event.target.value }))} onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              saveNewAttributeTerm()
            }
          }} /></label>
          {attributeError && <p className="admin-product-form-error" role="alert">{attributeError}</p>}
          <div className="admin-product-dialog-actions">
            <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setAttributeTermDialog(null)}>Cancel</button>
            <button type="button" className="admin-product-button admin-product-button-primary" disabled={!attributeTermDialog.name.trim()} onClick={saveNewAttributeTerm}>Add term</button>
          </div>
        </section>
      </div>}

      <div className="admin-product-form-actions">
        <button type="button" className="admin-product-button admin-product-button-muted" disabled={saving} onClick={() => navigateFromForm('/admin/products')}>Cancel</button>
        <button type="submit" name="productAction" value="draft" className="admin-product-button admin-product-button-muted" disabled={saving || hasComplianceErrors}>Save draft</button>
        <button type="submit" className="admin-product-button admin-product-button-primary" disabled={saving || hasComplianceErrors}>{saving ? 'Saving…' : productId ? 'Save changes' : 'Create product'}</button>
      </div>
    </form>
    {confirmationDialog}
    </>
  )
}

export default function AdminProducts({ path, onNavigate }) {
  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState('')
  const formMatch = path.match(/^\/admin\/products\/([^/]+)\/edit$/)
  const productId = formMatch ? decodeURIComponent(formMatch[1]) : null
  const isForm = path === '/admin/products/new' || Boolean(productId)

  useEffect(() => {
    if (!isForm) return undefined
    let active = true
    getAdminProductCategories()
      .then((rows) => {
        if (!active) return
        setCategoryError('')
        setCategories(rows)
      })
      .catch((requestError) => { if (active) setCategoryError(requestError.message) })
    return () => { active = false }
  }, [isForm])

  if (isForm && categoryError) {
    return <div className="admin-product-feedback is-error" role="alert"><strong>Categories couldn’t load</strong><p>{categoryError}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onNavigate('/admin/products')}>Back to products</button></div>
  }
  return isForm
    ? <ProductForm productId={productId} categories={categories} onNavigate={onNavigate} />
    : <ProductList onNavigate={onNavigate} />
}
