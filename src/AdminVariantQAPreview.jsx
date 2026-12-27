import { useEffect, useMemo, useRef, useState } from 'react'
import BrandLogo from './BrandLogo'
import './AdminVariantQAPreview.css'

const INITIAL_DIMENSIONS = [
  { name: 'Size', values: 'S, M, L, XL, XXL' },
  { name: 'Pack of', values: 'Pack of 1, Pack of 2, Pack of 3' },
  { name: 'Colour', values: 'Black, White, Navy' },
]

const PRODUCT_NAME = 'UVS Prime QA Demo T-Shirt'
const PRODUCT_DESCRIPTION = 'Temporary local QA demonstration. Not a real product.'
const MAX_COMBINATIONS = 100

function splitValues(value) {
  return value.split(/[,\n|]/).map((item) => item.trim()).filter(Boolean)
}

function combinationKey(attributes) {
  return JSON.stringify(Object.entries(attributes)
    .map(([name, value]) => [name.trim().toLowerCase(), value.trim().toLowerCase()])
    .sort(([left], [right]) => left.localeCompare(right)))
}

function generateCombinations(dimensions) {
  return dimensions.reduce((rows, dimension) => rows.flatMap((row) =>
    splitValues(dimension.values).map((value) => ({ ...row, [dimension.name.trim()]: value }))), [{}])
}

function skuPart(value) {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8) || 'OPT'
}

function createVariant(attributes, index, id = `demo-${index + 1}`) {
  const parts = Object.values(attributes).map(skuPart)
  return {
    id,
    attributes,
    sku: `QA-TS-${parts.join('-')}`,
    price: '799',
    mrp: '1199',
    stock: '12',
    active: true,
    imageUrl: '',
    imageName: '',
  }
}

function createInitialVariants() {
  return generateCombinations(INITIAL_DIMENSIONS)
    .map((attributes, index) => createVariant(attributes, index))
}

function validateDimensions(dimensions) {
  const errors = []
  const names = new Set()
  for (const [index, dimension] of dimensions.entries()) {
    const values = splitValues(dimension.values)
    if (!dimension.name.trim()) errors.push(`Option ${index + 1} needs a name.`)
    const normalizedName = dimension.name.trim().toLowerCase()
    if (normalizedName && names.has(normalizedName)) errors.push(`Option name “${dimension.name.trim()}” is duplicated.`)
    if (normalizedName) names.add(normalizedName)
    if (!values.length) errors.push(`${dimension.name.trim() || `Option ${index + 1}`} needs at least one value.`)
    if (values.length > 20) errors.push(`${dimension.name.trim() || `Option ${index + 1}`} supports up to 20 values.`)
    if (new Set(values.map((value) => value.toLowerCase())).size !== values.length) {
      errors.push(`${dimension.name.trim() || `Option ${index + 1}`} has duplicate values.`)
    }
  }
  const total = dimensions.reduce((count, dimension) => count * Math.max(1, splitValues(dimension.values).length), 1)
  if (total > MAX_COMBINATIONS) errors.push(`${total} combinations exceed the ${MAX_COMBINATIONS}-combination limit.`)
  return errors
}

function validateVariants(variants, dimensions) {
  const errorsById = new Map()
  const skuOwners = new Map()
  const combinationOwners = new Map()
  const allowedNames = dimensions.map((dimension) => dimension.name.trim().toLowerCase())
  const allowedValues = new Map(dimensions.map((dimension) => [
    dimension.name.trim().toLowerCase(),
    new Set(splitValues(dimension.values).map((value) => value.toLowerCase())),
  ]))

  function addError(id, message) {
    errorsById.set(id, [...(errorsById.get(id) || []), message])
  }

  for (const variant of variants) {
    const attributes = Object.entries(variant.attributes)
    const hasMissingChoice = attributes.length !== allowedNames.length
      || allowedNames.some((name) => {
        const selected = attributes.find(([attributeName]) => attributeName.trim().toLowerCase() === name)
        return !selected || !allowedValues.get(name)?.has(selected[1].trim().toLowerCase())
      })
    if (hasMissingChoice) addError(variant.id, 'Choose one valid value for every variation option.')

    const key = combinationKey(variant.attributes)
    if (combinationOwners.has(key)) {
      addError(variant.id, 'This variant combination is duplicated.')
      addError(combinationOwners.get(key), 'This variant combination is duplicated.')
    } else combinationOwners.set(key, variant.id)

    const sku = variant.sku.trim()
    if (!sku) addError(variant.id, 'SKU is required.')
    else if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(sku)) addError(variant.id, 'Use up to 80 letters, numbers, dots, underscores or hyphens for SKU.')
    else {
      const normalizedSku = sku.toLowerCase()
      if (skuOwners.has(normalizedSku)) {
        addError(variant.id, 'SKU must be unique across variants.')
        addError(skuOwners.get(normalizedSku), 'SKU must be unique across variants.')
      } else skuOwners.set(normalizedSku, variant.id)
    }

    const price = variant.price.trim() === '' ? Number.NaN : Number(variant.price)
    const mrp = variant.mrp.trim() === '' ? null : Number(variant.mrp)
    const stock = variant.stock.trim() === '' ? Number.NaN : Number(variant.stock)
    if (!Number.isFinite(price)) addError(variant.id, 'Enter a valid selling price.')
    else if (price < 0) addError(variant.id, 'Selling price cannot be negative.')
    if (mrp !== null && (!Number.isFinite(mrp) || mrp < 0)) addError(variant.id, 'MRP must be a non-negative number.')
    else if (mrp !== null && Number.isFinite(price) && mrp < price) addError(variant.id, 'MRP must be at least the selling price.')
    if (!Number.isFinite(stock)) addError(variant.id, 'Enter a valid stock quantity.')
    else if (stock < 0) addError(variant.id, 'Stock cannot be negative.')
    else if (!Number.isInteger(stock)) addError(variant.id, 'Stock quantity must be a whole number.')
  }
  return errorsById
}

function releaseLocalImages(variants, objectUrls) {
  for (const variant of variants) {
    if (variant.imageUrl && objectUrls.has(variant.imageUrl)) {
      URL.revokeObjectURL(variant.imageUrl)
      objectUrls.delete(variant.imageUrl)
    }
  }
}

export default function AdminVariantQAPreview() {
  const [dimensions, setDimensions] = useState(() => INITIAL_DIMENSIONS.map((dimension) => ({ ...dimension })))
  const [variants, setVariants] = useState(createInitialVariants)
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState({ Size: '', 'Pack of': '', Colour: '' })
  const [expandedIds, setExpandedIds] = useState(() => new Set())
  const [validated, setValidated] = useState(false)
  const [notice, setNotice] = useState('')
  const objectUrls = useRef(new Set())
  const idCounter = useRef(variants.length)

  useEffect(() => () => {
    for (const url of objectUrls.current) URL.revokeObjectURL(url)
    objectUrls.current.clear()
  }, [])

  const dimensionErrors = useMemo(() => validateDimensions(dimensions), [dimensions])
  const variantErrors = useMemo(
    () => validated ? validateVariants(variants, dimensions) : new Map(),
    [dimensions, validated, variants],
  )
  const possibleCombinations = useMemo(() => {
    if (validateDimensions(dimensions).length) return 0
    return generateCombinations(dimensions).length
  }, [dimensions])
  const visibleVariants = useMemo(() => {
    const query = search.trim().toLowerCase()
    return variants.filter((variant) => {
      const matchesSearch = !query
        || variant.sku.toLowerCase().includes(query)
        || Object.values(variant.attributes).some((value) => value.toLowerCase().includes(query))
      const matchesFilters = Object.entries(filters).every(([name, value]) =>
        !value || variant.attributes[name] === value)
      return matchesSearch && matchesFilters
    })
  }, [filters, search, variants])
  const invalidVariantCount = [...variantErrors.values()].filter((messages) => messages.length).length

  function setDimension(index, key, value) {
    setDimensions((current) => current.map((dimension, itemIndex) =>
      itemIndex === index ? { ...dimension, [key]: value } : dimension))
    setNotice('')
  }

  function updateVariant(id, key, value) {
    setVariants((current) => current.map((variant) =>
      variant.id === id ? { ...variant, [key]: value } : variant))
  }

  function updateVariantAttribute(id, name, value) {
    setVariants((current) => current.map((variant) =>
      variant.id === id ? { ...variant, attributes: { ...variant.attributes, [name]: value } } : variant))
  }

  function validateDemo() {
    setValidated(true)
    const errors = validateDimensions(dimensions)
    const rowErrors = validateVariants(variants, dimensions)
    const count = dimensions.reduce((total, dimension) => total * Math.max(1, splitValues(dimension.values).length), 1)
    if (count > MAX_COMBINATIONS) errors.push(`${count} combinations exceed the ${MAX_COMBINATIONS}-combination limit.`)
    const rowErrorCount = [...rowErrors.values()].reduce((total, messages) => total + messages.length, 0)
    setNotice(errors.length || rowErrorCount
      ? `Local validation found ${errors.length + rowErrorCount} issue${errors.length + rowErrorCount === 1 ? '' : 's'}. No server validation was performed.`
      : `Local checks passed for ${variants.length} demo variants. These checks do not replace server-side validation.`)
  }

  function regenerateVariants() {
    const errors = validateDimensions(dimensions)
    if (errors.length) {
      setValidated(true)
      setNotice('Fix the variation option errors before regenerating.')
      return
    }
    const generated = generateCombinations(dimensions)
    if (generated.length > MAX_COMBINATIONS) {
      setValidated(true)
      setNotice(`${generated.length} combinations exceed the ${MAX_COMBINATIONS}-combination limit. No variants were regenerated.`)
      return
    }
    const existing = new Map()
    for (const variant of variants) {
      const key = combinationKey(variant.attributes)
      if (!existing.has(key)) existing.set(key, variant)
    }
    const nextVariants = generated.map((attributes, index) => {
      const previous = existing.get(combinationKey(attributes))
      return previous || createVariant(attributes, index, `demo-generated-${idCounter.current++}`)
    })
    const retainedIds = new Set(nextVariants.map((variant) => variant.id))
    releaseLocalImages(variants.filter((variant) => !retainedIds.has(variant.id)), objectUrls.current)
    setVariants(nextVariants)
    setExpandedIds(new Set())
    setValidated(false)
    setNotice(`Generated ${nextVariants.length} unique combinations. Existing matching edits were preserved.`)
  }

  function addVariant() {
    const errors = validateDimensions(dimensions)
    const generated = errors.length ? [] : generateCombinations(dimensions)
    if (errors.length) {
      setValidated(true)
      setNotice('Fix the variation option errors before adding a combination.')
      return
    }
    if (generated.length > MAX_COMBINATIONS) {
      setValidated(true)
      setNotice(`${generated.length} combinations exceed the ${MAX_COMBINATIONS}-combination limit.`)
      return
    }
    const existingKeys = new Set(variants.map((variant) => combinationKey(variant.attributes)))
    const next = generated.find((attributes) => !existingKeys.has(combinationKey(attributes)))
    if (!next) {
      setNotice('All valid combinations are already present.')
      return
    }
    const id = `demo-added-${idCounter.current++}`
    setVariants((current) => [...current, createVariant(next, current.length, id)])
    setValidated(false)
    setNotice('Added one local demo variant.')
  }

  function removeVariant(variant) {
    releaseLocalImages([variant], objectUrls.current)
    setVariants((current) => current.filter((item) => item.id !== variant.id))
    setExpandedIds((current) => {
      const next = new Set(current)
      next.delete(variant.id)
      return next
    })
    setNotice('Removed one local demo variant.')
  }

  function selectLocalImage(id, event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setNotice('Select an image file for a local-only preview.')
      return
    }
    const imageUrl = URL.createObjectURL(file)
    objectUrls.current.add(imageUrl)
    const previous = variants.find((variant) => variant.id === id)
    if (previous?.imageUrl && objectUrls.current.has(previous.imageUrl)) {
      URL.revokeObjectURL(previous.imageUrl)
      objectUrls.current.delete(previous.imageUrl)
    }
    setVariants((current) => current.map((variant) => {
      if (variant.id !== id) return variant
      return { ...variant, imageUrl, imageName: file.name }
    }))
    setNotice('Image preview is local to this browser session; it was not uploaded.')
  }

  function removeLocalImage(variant) {
    releaseLocalImages([variant], objectUrls.current)
    updateVariant(variant.id, 'imageUrl', '')
    updateVariant(variant.id, 'imageName', '')
    setNotice('Removed the local image preview.')
  }

  function resetDemo() {
    releaseLocalImages(variants, objectUrls.current)
    setDimensions(INITIAL_DIMENSIONS.map((dimension) => ({ ...dimension })))
    setVariants(createInitialVariants())
    setSearch('')
    setFilters({ Size: '', 'Pack of': '', Colour: '' })
    setExpandedIds(new Set())
    setValidated(false)
    idCounter.current = INITIAL_DIMENSIONS.reduce((count, dimension) => count * splitValues(dimension.values).length, 1)
    setNotice('Demo reset to its initial local state.')
  }

  return (
    <main className="variant-qa">
      <div className="variant-qa-banner">
        <strong>ISOLATED LOCAL QA PREVIEW</strong>
        <span>In-memory demo only. No API, upload, database, or persistent storage is used.</span>
      </div>
      <header className="variant-qa-header">
        <a className="variant-qa-brand" href="/admin-preview" aria-label="UVS Prime admin preview">
          <BrandLogo variant="admin-sidebar" />
          <span><small>PRODUCT VARIANT QA</small></span>
        </a>
        <span className="variant-qa-dev-badge">DEVELOPMENT ONLY</span>
      </header>

      <div className="variant-qa-content">
        <section className="variant-qa-product-card" aria-labelledby="variant-qa-title">
          <div className="variant-qa-product-copy">
            <p className="variant-qa-eyebrow">LOCAL DEMO PRODUCT · NOT FOR SALE</p>
            <h1 id="variant-qa-title">{PRODUCT_NAME}</h1>
            <p>{PRODUCT_DESCRIPTION}</p>
          </div>
          <div className="variant-qa-summary">
            <div><span>Possible combinations</span><strong>{possibleCombinations}</strong></div>
            <div><span>Current variants</span><strong>{variants.length}</strong></div>
            <div><span>Invalid variants</span><strong className={invalidVariantCount ? 'is-invalid' : ''}>{invalidVariantCount}</strong></div>
          </div>
        </section>

        <section className="variant-qa-panel" aria-labelledby="variant-qa-options-title">
          <div className="variant-qa-panel-heading">
            <div><p className="variant-qa-eyebrow">VARIATION SETUP</p><h2 id="variant-qa-options-title">Option dimensions</h2></div>
            <p>Separate values with commas, new lines, or |. Each option supports up to 20 values.</p>
          </div>
          <div className="variant-qa-dimensions">
            {dimensions.map((dimension, index) => (
              <label className="variant-qa-dimension" key={`dimension-${index}`}>
                <span>Option name</span>
                <input value={dimension.name} maxLength="80" onChange={(event) => setDimension(index, 'name', event.target.value)} />
                <span>Values</span>
                <textarea rows="2" value={dimension.values} onChange={(event) => setDimension(index, 'values', event.target.value)} />
                {validated && validateDimensions([dimension]).length > 0 && (
                  <small className="variant-qa-inline-error" role="alert">{validateDimensions([dimension]).join(' ')}</small>
                )}
              </label>
            ))}
          </div>
          {validated && dimensionErrors.length > 0 && <div className="variant-qa-error-list" role="alert">{dimensionErrors.map((error) => <p key={error}>{error}</p>)}</div>}
          <div className="variant-qa-toolbar">
            <span className="variant-qa-limit-note">Generation limit: {MAX_COMBINATIONS} combinations</span>
            <div className="variant-qa-actions">
              <button type="button" className="variant-qa-button is-secondary" onClick={validateDemo}>Validate local demo</button>
              <button type="button" className="variant-qa-button is-secondary" onClick={addVariant}>Add combination</button>
              <button type="button" className="variant-qa-button is-primary" onClick={regenerateVariants}>Regenerate combinations</button>
              <button type="button" className="variant-qa-button is-reset" onClick={resetDemo}>Reset demo</button>
            </div>
          </div>
        </section>

        <section className="variant-qa-panel" aria-labelledby="variant-qa-list-title">
          <div className="variant-qa-panel-heading">
            <div><p className="variant-qa-eyebrow">LOCAL VARIANT EDITOR</p><h2 id="variant-qa-list-title">Variant combinations</h2></div>
            <span className="variant-qa-result-count">{visibleVariants.length} of {variants.length} shown</span>
          </div>
          <div className="variant-qa-filters">
            <label className="variant-qa-search"><span>Search variants</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search SKU or option value" /></label>
            {dimensions.map((dimension) => (
              <label key={`filter-${dimension.name}`}><span>Filter {dimension.name}</span>
                <select value={filters[dimension.name] || ''} onChange={(event) => setFilters((current) => ({ ...current, [dimension.name]: event.target.value }))}>
                  <option value="">All {dimension.name.toLowerCase()}</option>
                  {splitValues(dimension.values).map((value) => <option value={value} key={value}>{value}</option>)}
                </select>
              </label>
            ))}
            <button type="button" className="variant-qa-button is-secondary" onClick={() => { setSearch(''); setFilters({ Size: '', 'Pack of': '', Colour: '' }) }}>Clear filters</button>
          </div>

          <div className="variant-qa-table-wrap">
            <table className="variant-qa-table">
              <thead><tr><th>Variant</th><th>SKU</th><th>Selling price</th><th>MRP</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {visibleVariants.map((variant) => {
                  const errors = variantErrors.get(variant.id) || []
                  const expanded = expandedIds.has(variant.id)
                  return (
                    <tr className="variant-qa-row" key={variant.id}>
                      <td data-label="Variant">
                        <div className="variant-qa-combination">
                          {dimensions.map((dimension) => (
                            <label key={`${variant.id}-${dimension.name}`}>
                              <span>{dimension.name}</span>
                              <select aria-label={`${dimension.name} for ${variant.sku}`} value={variant.attributes[dimension.name] || ''} onChange={(event) => updateVariantAttribute(variant.id, dimension.name, event.target.value)}>
                                <option value="">Choose…</option>
                                {splitValues(dimension.values).map((value) => <option value={value} key={value}>{value}</option>)}
                              </select>
                            </label>
                          ))}
                          {errors.filter((error) => error.includes('combination') || error.includes('valid value')).map((error) => <small className="variant-qa-inline-error" role="alert" key={error}>{error}</small>)}
                        </div>
                      </td>
                      <td data-label="SKU">
                        <input aria-label={`SKU for ${variant.sku}`} value={variant.sku} maxLength="80" onChange={(event) => updateVariant(variant.id, 'sku', event.target.value)} />
                        {errors.filter((error) => error.includes('SKU')).map((error) => <small className="variant-qa-inline-error" role="alert" key={error}>{error}</small>)}
                      </td>
                      <td data-label="Selling price">
                        <input aria-label={`Selling price for ${variant.sku}`} type="number" step="0.01" value={variant.price} onChange={(event) => updateVariant(variant.id, 'price', event.target.value)} />
                        {errors.filter((error) => error.includes('price')).map((error) => <small className="variant-qa-inline-error" role="alert" key={error}>{error}</small>)}
                      </td>
                      <td data-label="MRP">
                        <input aria-label={`MRP for ${variant.sku}`} type="number" step="0.01" value={variant.mrp} onChange={(event) => updateVariant(variant.id, 'mrp', event.target.value)} />
                        {errors.filter((error) => error.includes('MRP')).map((error) => <small className="variant-qa-inline-error" role="alert" key={error}>{error}</small>)}
                      </td>
                      <td data-label="Stock">
                        <input aria-label={`Stock for ${variant.sku}`} type="number" step="any" value={variant.stock} onChange={(event) => updateVariant(variant.id, 'stock', event.target.value)} />
                        {errors.filter((error) => error.includes('Stock') || error.includes('stock')).map((error) => <small className="variant-qa-inline-error" role="alert" key={error}>{error}</small>)}
                      </td>
                      <td data-label="Status">
                        <label className="variant-qa-active"><input type="checkbox" checked={variant.active} onChange={(event) => updateVariant(variant.id, 'active', event.target.checked)} /><span>{variant.active ? 'Enabled' : 'Disabled'}</span></label>
                      </td>
                      <td data-label="Actions">
                        <div className="variant-qa-row-actions">
                          <button type="button" className="variant-qa-link" aria-expanded={expanded} onClick={() => setExpandedIds((current) => {
                            const next = new Set(current)
                            if (next.has(variant.id)) next.delete(variant.id)
                            else next.add(variant.id)
                            return next
                          })}>{expanded ? 'Hide details' : 'Details'}</button>
                          <button type="button" className="variant-qa-link is-danger" onClick={() => removeVariant(variant)}>Remove</button>
                        </div>
                        {expanded && (
                          <div className="variant-qa-details">
                            <strong>Local image preview</strong>
                            {variant.imageUrl
                              ? <img src={variant.imageUrl} alt={`Local preview for ${variant.sku}`} />
                              : <span className="variant-qa-image-empty">No local image selected</span>}
                            <label className="variant-qa-file">
                              <span>{variant.imageUrl ? 'Choose another local image' : 'Choose local image'}</span>
                              <input type="file" accept="image/*" onChange={(event) => selectLocalImage(variant.id, event)} />
                            </label>
                            {variant.imageName && <small>{variant.imageName}</small>}
                            {variant.imageUrl && <button type="button" className="variant-qa-link is-danger" onClick={() => removeLocalImage(variant)}>Remove image preview</button>}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {!visibleVariants.length && <tr><td className="variant-qa-empty" colSpan="7">No local demo variants match these search and filter values.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        {notice && <p className="variant-qa-notice" role="status">{notice}</p>}
        <p className="variant-qa-footnote">All changes exist only in this page’s memory. Refreshing resets the demo. Local validation is for UI testing only and does not replace server-side validation.</p>
      </div>
    </main>
  )
}
