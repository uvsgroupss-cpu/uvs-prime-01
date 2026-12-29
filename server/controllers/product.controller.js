import {
  availableProductOwnershipWhere,
  getActiveCategoryIds,
  buildProductWhere,
  productOrderBy,
  productQuerySchema,
} from '../product-search.js'
import { recordStockMovement, setStockLevel, stockIdempotencyKey } from '../product-inventory.js'
import { validateProductVariants, validateVariationAttributes } from '../product-variations.js'
import { createProductSchema, productListQuerySchema, updateProductWithVariantsSchema } from '../product-validation.js'
import { LOW_STOCK_THRESHOLD } from '../product-constants.js'
import { getPublicCatalog, invalidatePublicCatalogCache } from '../public-catalog-cache.js'

function money(value) {
  return Number(value || 0)
}

function publicCommerceMetadata(metadata = {}) {
  const publicFields = [
    'returnPolicy',
    'returnPolicyDesc',
    'returnPolicyDetails',
    'warrantyPolicy',
    'warrantyPolicyDesc',
    'warrantyPolicyDetails',
    'showSecureBadge',
    'isReturnable',
    'freeDelivery',
    'sku',
    'gtin',
    'weight',
    'dimensions',
    'highlights',
  ]
  return Object.fromEntries(publicFields
    .filter((field) => metadata[field] !== undefined)
    .map((field) => [field, metadata[field]]))
}

export function serializeProduct(product, { detailed = false, discovery = false } = {}) {
  const variants = Array.isArray(product.variants) ? product.variants : null
  const activeVariants = variants?.filter((variant) => variant.isActive) || []
  const lowestVariant = activeVariants.slice().sort((left, right) => money(left.price) - money(right.price))[0]
  const price = lowestVariant ? money(lowestVariant.price) : money(product.price)
  const isVariable = product.productType === 'variable'
  const inStock = isVariable && variants
    ? activeVariants.some((variant) => variant.stock > 0)
    : product.stock > 0
  const data = {
    id: product.id,
    slug: product.slug,
    name: product.name,
    category: product.category?.name || '',
    categorySlug: product.category?.slug || '',
    image: product.image,
    badge: product.badge,
    badgeClass: product.badgeClass,
    badgeEnabled: product.badgeEnabled ?? true,
    rating: Number(product.rating),
    reviews: `(${product.reviewCount.toLocaleString('en-IN')})`,
    description: product.description,
    price: `${isVariable ? 'From ' : ''}₹${price.toLocaleString('en-IN')}`,
    original: isVariable || !product.originalPrice ? '' : `₹${money(product.originalPrice).toLocaleString('en-IN')}`,
    numericPrice: price,
    inStock,
  }
  if (discovery && !isVariable) {
    if (product.brand) data.brand = product.brand
    return data
  }
  data.originalPrice = product.originalPrice === null ? null : money(product.originalPrice)
  data.brand = product.brand || ''
  data.skuPrefix = product.skuPrefix || ''
  data.gstRate = product.gstRate
  data.commerceMetadata = publicCommerceMetadata(product.commerceMetadata)
  if (detailed) data.maxOrderQuantity = Math.min(50, Math.max(0, product.stock))
  if (detailed || isVariable) {
    data.productType = product.productType || 'simple'
    data.shortDescription = product.shortDescription || ''
    data.gallery = product.gallery || []
    data.images = product.gallery || []
    data.tags = product.tags || []
    data.seoTitle = product.seoTitle || ''
    data.seoDescription = product.seoDescription || ''
  }
  if (detailed && Array.isArray(product.priceHistory)) {
    data.priceHistory = product.priceHistory.map((entry) => ({
      id: entry.id,
      price: money(entry.price),
      recordedAt: entry.recordedAt.toISOString(),
    }))
  }
  if (Array.isArray(product.variants)) {
    data.variationAttributes = product.variationAttributes || []
    data.variants = product.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      attributes: variant.attributes,
      price: money(variant.price),
      originalPrice: variant.originalPrice === null ? null : money(variant.originalPrice),
      maxOrderQuantity: Math.min(50, Math.max(0, variant.stock)),
      weight: variant.weight === null ? null : money(variant.weight),
      length: variant.length === null ? null : money(variant.length),
      breadth: variant.breadth === null ? null : money(variant.breadth),
      height: variant.height === null ? null : money(variant.height),
      image: variant.image || product.image,
      gallery: variant.gallery || [],
      commerceMetadata: typeof variant.commerceMetadata?.description === 'string'
        ? { description: variant.commerceMetadata.description }
        : {},
      isActive: variant.isActive,
    }))
  }
  return data
}

export function buildPublicProductWhere(slug) {
  return {
    isActive: true,
    status: 'published',
    OR: [{ slug }, { id: slug }],
    AND: [
      { OR: [{ categoryId: null }, { category: { is: { isActive: true } } }] },
      availableProductOwnershipWhere(),
    ],
  }
}

function productPagination(query) {
  const input = productQuerySchema.pick({ page: true, limit: true }).parse(query)
  const page = Math.max(1, Number.parseInt(input.page, 10) || 1)
  const limit = Math.min(48, Math.max(1, Number.parseInt(input.limit, 10) || 12))
  return { page, limit, skip: (page - 1) * limit }
}

function categoryIdsFromProduct(product) {
  return Array.isArray(product.categoryAssignments)
    ? product.categoryAssignments.map((assignment) => assignment.categoryId)
    : product.categoryId ? [product.categoryId] : []
}

function productData(product) {
  const data = {
    id: product.id,
    slug: product.slug,
    name: product.name,
    description: product.description,
    image: product.image,
    badge: product.badge,
    badgeClass: product.badgeClass,
    badgeEnabled: product.badgeEnabled ?? true,
    price: Number(product.price),
    originalPrice: product.originalPrice === null ? null : Number(product.originalPrice),
    gstRate: product.gstRate ?? null,
    rating: Number(product.rating),
    reviewCount: product.reviewCount,
    stock: product.stock,
    isActive: product.isActive,
    isFeatured: product.isFeatured,
    isTrending: product.isTrending,
    isNewArrival: product.isNewArrival,
    categoryId: product.categoryId,
    categoryIds: categoryIdsFromProduct(product),
    fssaiLicense: product.fssaiLicense ?? null,
    cosmeticLicense: product.cosmeticLicense ?? null,
    bisRegistration: product.bisRegistration ?? null,
    categories: Array.isArray(product.categoryAssignments)
      ? product.categoryAssignments.map((assignment) => assignment.category)
        .filter(Boolean)
        .map((category) => ({ id: category.id, name: category.name, slug: category.slug }))
      : product.category ? [{
        id: product.category.id,
        name: product.category.name,
        slug: product.category.slug,
      }] : [],
    productType: product.productType || 'simple',
    status: product.status || (product.isActive ? 'published' : 'archived'),
    brand: product.brand || '',
    skuPrefix: product.skuPrefix || '',
    shortDescription: product.shortDescription || '',
    gallery: product.gallery || [],
    videoUrl: product.videoUrl || '',
    sizeChartImage: product.sizeChartImage || '',
    tags: product.tags || [],
    seoTitle: product.seoTitle || '',
    seoDescription: product.seoDescription || '',
    variationAttributes: product.variationAttributes || [],
    commerceMetadata: product.commerceMetadata || {},
    category: product.category ? {
      id: product.category.id,
      name: product.category.name,
      slug: product.category.slug,
    } : null,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  }
  if (Array.isArray(product.variants)) data.variants = product.variants.map(variantData)
  return data
}

function variantData(variant) {
  return {
    id: variant.id,
    sku: variant.sku,
    attributes: variant.attributes,
    price: Number(variant.price),
    originalPrice: variant.originalPrice === null ? null : Number(variant.originalPrice),
    stock: variant.stock,
    weight: variant.weight === null ? null : Number(variant.weight),
    length: variant.length === null ? null : Number(variant.length),
    breadth: variant.breadth === null ? null : Number(variant.breadth),
    height: variant.height === null ? null : Number(variant.height),
    image: variant.image,
    gallery: variant.gallery || [],
    videoUrl: variant.videoUrl || '',
    commerceMetadata: variant.commerceMetadata || {},
    isActive: variant.isActive,
  }
}

function productInputStatus(input) {
  return input.status || (input.isActive ? 'published' : 'draft')
}

function sendNotFound(response) {
  response.status(404).json({ error: { message: 'Product not found.' } })
}

async function validateActiveCategory(prisma, categoryId) {
  if (!categoryId) return
  const category = await prisma.category.findFirst({
    where: { id: categoryId, isActive: true },
    select: { id: true },
  })
  if (!category) {
    const error = new Error('Select an existing active category.')
    error.status = 400
    throw error
  }
}

async function validateActiveCategories(prisma, categoryIds) {
  for (const categoryId of categoryIds) await validateActiveCategory(prisma, categoryId)
}

async function saveProductCategories(tx, productId, categoryIds) {
  await tx.productCategory.deleteMany({ where: { productId } })
  if (categoryIds.length) {
    await tx.productCategory.createMany({
      data: categoryIds.map((categoryId) => ({ productId, categoryId })),
      skipDuplicates: true,
    })
  }
}

async function saveProductVariants(tx, productId, variationAttributes, rawVariants, { actorId, idempotencyKey }) {
  const attributes = validateVariationAttributes(variationAttributes)
  const variants = validateProductVariants(rawVariants.map(({ combinationKey: _combinationKey, ...variant }) => variant), attributes)
  const existing = await tx.productVariant.findMany({ where: { productId } })
  const otherSku = await tx.productVariant.findFirst({
    where: { sku: { in: variants.map((variant) => variant.sku) }, productId: { not: productId } },
    select: { sku: true },
  })
  if (otherSku) {
    const error = new Error(`SKU ${otherSku.sku} is already assigned to another variation.`)
    error.status = 409
    throw error
  }
  const existingById = new Map(existing.map((variant) => [variant.id, variant]))
  const existingByKey = new Map(existing.map((variant) => [variant.combinationKey, variant]))
  const claimedIds = new Set()
  const matched = variants.map((variant) => {
    const current = variant.id ? existingById.get(variant.id) : existingByKey.get(variant.combinationKey)
    if (variant.id && !current) {
      const error = new Error('A variation does not belong to this product.')
      error.status = 400
      throw error
    }
    if (current && claimedIds.has(current.id)) {
      const error = new Error('A variation was submitted more than once.')
      error.status = 400
      throw error
    }
    if (current) claimedIds.add(current.id)
    return { input: variant, current }
  })

  for (const current of existing) {
    if (claimedIds.has(current.id)) {
      await tx.productVariant.update({
        where: { id: current.id },
        data: { sku: `~tmp~${current.id}`, combinationKey: `~tmp~${current.id}` },
      })
    } else if (current.isActive) {
      await tx.productVariant.update({
        where: { id: current.id },
        data: { isActive: false },
      })
    }
  }

  for (const { input, current } of matched) {
    const { id: _id, combinationKey, ...data } = input
    const requestedStock = data.stock
    delete data.stock
    if (current) {
      await tx.productVariant.update({
        where: { id: current.id },
        data: { ...data, combinationKey },
      })
      if (requestedStock !== current.stock) {
        await setStockLevel(tx, {
          productId,
          variantId: current.id,
          quantity: requestedStock,
          reason: 'manual_adjustment',
          idempotencyKey: `${idempotencyKey}:variant:${current.id}`,
          actorId,
          note: 'Stock quantity changed in the product editor.',
        })
      }
    } else {
      const created = await tx.productVariant.create({
        data: { ...data, stock: 0, productId, combinationKey },
      })
      if (requestedStock > 0) {
        await recordStockMovement(tx, {
          productId,
          variantId: created.id,
          quantityDelta: requestedStock,
          reason: 'initial_stock',
          idempotencyKey: `${idempotencyKey}:variant:${created.id}:initial`,
          actorId,
        })
      }
    }
  }
  const activeVariants = await tx.productVariant.findMany({
    where: { productId, isActive: true },
    orderBy: [{ price: 'asc' }, { id: 'asc' }],
  })
  await tx.product.update({
    where: { id: productId },
    data: {
      price: activeVariants.length ? Math.min(...activeVariants.map((variant) => Number(variant.price))) : 0,
      originalPrice: null,
      stock: Math.min(2147483647, activeVariants.reduce((total, variant) => total + variant.stock, 0)),
    },
  })
}

export function createProductController({ prisma }) {
  return {
    listCategoryProducts: async (request, response) => {
      const category = await prisma.category.findUnique({ where: { slug: request.params.slug } })
      if (!category || !category.isActive) return response.status(404).json({ error: { message: 'Category not found.' } })
      const { page, limit, skip } = productPagination(request.query)
      const categoryRows = await prisma.category.findMany({ where: { isActive: true }, select: { id: true, parentId: true } })
      const categoryIds = new Set([category.id])
      let frontier = [category.id]
      while (frontier.length) {
        const children = categoryRows.filter((row) => row.parentId && frontier.includes(row.parentId) && !categoryIds.has(row.id))
        frontier = children.map((row) => row.id)
        frontier.forEach((id) => categoryIds.add(id))
      }
      const where = {
        isActive: true,
        status: 'published',
        categoryId: { in: [...categoryIds] },
        ...availableProductOwnershipWhere(),
      }
      const [items, total] = await Promise.all([
        prisma.product.findMany({ where, include: { category: true }, orderBy: { createdAt: 'desc' }, skip, take: limit }),
        prisma.product.count({ where }),
      ])
      response.json({ data: items.map(serializeProduct), meta: { page, limit, total, pages: Math.ceil(total / limit) } })
    },

    listProducts: async (request, response, forcedKind = null) => {
      const input = productQuerySchema.parse(request.query)
      const { page, limit } = productPagination(request.query)
      const category = input.category || ''
      const categoryIds = await getActiveCategoryIds(prisma, category)
      const kind = forcedKind || input.kind
      const where = buildProductWhere({ ...input, kind }, categoryIds)
      const orderBy = productOrderBy(input.sort)
      const publicCategoryWhere = {
        AND: [
          { OR: [{ categoryId: null }, { category: { is: { isActive: true } } }] },
          availableProductOwnershipWhere(),
        ],
      }
      const [total, priceBounds, categoryList] = await Promise.all([
        prisma.product.count({ where }),
        getPublicCatalog('product-price-bounds', 60_000, () => prisma.product.aggregate({
          where: { isActive: true, status: 'published', ...publicCategoryWhere },
          _min: { price: true },
          _max: { price: true },
        })),
        getPublicCatalog('product-filter-categories', 60_000, () => prisma.category.findMany({
          where: { isActive: true },
          select: { id: true, name: true, slug: true, image: true, parentId: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        })),
      ])
      const pageCount = Math.ceil(total / limit)
      const resultPage = pageCount ? Math.min(page, pageCount) : 1
      const items = await prisma.product.findMany({
        where,
        include: { category: { select: { name: true, slug: true } } },
        orderBy,
        skip: (resultPage - 1) * limit,
        take: limit,
      })
      const serializedItems = items.map((product) => serializeProduct(product, { discovery: request.path === '/products/discovery' }))
      const filters = { minPrice: money(priceBounds._min.price), maxPrice: money(priceBounds._max.price), categories: categoryList, stockAvailable: true }
      if (request.path === '/products/discovery') {
        return response.json({
          data: { items: serializedItems, total, page: resultPage, pageSize: limit, totalPages: pageCount, filters },
        })
      }
      response.json({
        data: serializedItems,
        meta: { page: resultPage, limit, total, pages: pageCount },
        filters,
      })
    },

    getRelatedProducts: async (request, response) => {
      const product = await prisma.product.findFirst({ where: buildPublicProductWhere(request.params.slug) })
      if (!product) return sendNotFound(response)
      const items = product.categoryId ? await prisma.product.findMany({
        where: {
          isActive: true,
          status: 'published',
          categoryId: product.categoryId,
          id: { not: product.id },
          category: { is: { isActive: true } },
          ...availableProductOwnershipWhere(),
        },
        include: { category: true },
        orderBy: { isFeatured: 'desc' },
        take: 8,
      }) : []
      response.json({ data: items.map(serializeProduct) })
    },

    getProduct: async (request, response) => {
      const product = await prisma.product.findFirst({
        where: buildPublicProductWhere(request.params.slug),
        include: {
          category: true,
          priceHistory: { orderBy: { recordedAt: 'asc' } },
          variants: { where: { isActive: true }, orderBy: [{ price: 'asc' }, { id: 'asc' }] },
        },
      })
      if (!product) return sendNotFound(response)
      response.json({ data: serializeProduct(product, { detailed: true }) })
    },

    listAdminProducts: async (request, response) => {
      const input = productListQuerySchema.parse(request.query)
      const where = {
        ...(input.q || input.categoryId ? {
          AND: [
            ...(input.q ? [{ OR: [
              { name: { contains: input.q, mode: 'insensitive' } },
              { slug: { contains: input.q, mode: 'insensitive' } },
              { description: { contains: input.q, mode: 'insensitive' } },
            ] }] : []),
            ...(input.categoryId ? [{ OR: [
              { categoryId: input.categoryId },
              { categoryAssignments: { some: { categoryId: input.categoryId } } },
            ] }] : []),
          ],
        } : {}),
        ...(input.status === 'active' || input.status === 'published' ? { isActive: true, status: 'published' } : {}),
        ...(input.status === 'inactive' ? { isActive: false } : {}),
        ...(input.status === 'draft' || input.status === 'archived' ? { status: input.status } : {}),
        ...(input.stockStatus === 'in-stock' ? { stock: { gt: LOW_STOCK_THRESHOLD } } : {}),
        ...(input.stockStatus === 'low-stock' ? { stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } } : {}),
        ...(input.stockStatus === 'out-of-stock' ? { stock: 0 } : {}),
      }
      const [rows, total] = await Promise.all([
        prisma.product.findMany({
          where,
          include: {
            category: { select: { id: true, name: true, slug: true } },
            categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
          },
          orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.product.count({ where }),
      ])
      response.json({
        data: {
          items: rows.map(productData),
          lowStockThreshold: LOW_STOCK_THRESHOLD,
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    },

    createAdminProduct: async (request, response) => {
      const input = createProductSchema.parse(request.body)
      await validateActiveCategory(prisma, input.categoryId)
      const categoryIds = input.categoryIds || (input.categoryId ? [input.categoryId] : [])
      await validateActiveCategories(prisma, categoryIds)
      const variationAttributes = input.productType === 'variable'
        ? validateVariationAttributes(input.variationAttributes)
        : []
      if (input.productType === 'simple' && input.variants?.length) {
        const error = new Error('Simple products cannot contain variations.')
        error.status = 400
        throw error
      }
      const variants = input.productType === 'variable'
        ? validateProductVariants(input.variants, variationAttributes)
        : []
      if (input.productType === 'variable' && productInputStatus(input) === 'published' && !variants.some((variant) => variant.isActive)) {
        const error = new Error('Publish a variable product only after activating at least one variation.')
        error.status = 400
        throw error
      }
      const fields = { ...input }
      delete fields.variants
      delete fields.categoryIds
      const productInput = {
        ...fields,
        stock: 0,
        status: productInputStatus(input),
        isActive: productInputStatus(input) === 'published',
      }
      const idempotencyKey = stockIdempotencyKey(request)
      const created = await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: productInput,
          include: {
            category: { select: { id: true, name: true, slug: true } },
            categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
          },
        })
        if (input.categoryIds) await saveProductCategories(tx, product.id, categoryIds)
        if (input.productType === 'variable') {
          await saveProductVariants(tx, product.id, variationAttributes, variants, {
            actorId: request.user.id,
            idempotencyKey,
          })
          return tx.product.findUnique({
            where: { id: product.id },
            include: {
              category: { select: { id: true, name: true, slug: true } },
              categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
              variants: true,
            },
          })
        }
        if (input.stock > 0) {
          await recordStockMovement(tx, {
            productId: product.id,
            quantityDelta: input.stock,
            reason: 'initial_stock',
            idempotencyKey: `${idempotencyKey}:product:${product.id}:initial`,
            actorId: request.user.id,
          })
        }
        await tx.productPriceHistory.create({ data: { productId: product.id, price: input.price } })
        return tx.product.findUnique({
          where: { id: product.id },
          include: {
            category: { select: { id: true, name: true, slug: true } },
            categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
            variants: true,
          },
        })
      })
      invalidatePublicCatalogCache()
      response.status(201).json({ data: productData(created) })
    },

    getAdminProduct: async (request, response) => {
      const product = await prisma.product.findUnique({
        where: { id: request.params.id },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
          variants: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        },
      })
      if (!product) return sendNotFound(response)
      response.json({ data: productData(product) })
    },

    updateAdminProduct: async (request, response) => {
      const input = updateProductWithVariantsSchema.parse(request.body)
      const idempotencyKey = stockIdempotencyKey(request)
      if (Object.hasOwn(input, 'categoryId')) await validateActiveCategory(prisma, input.categoryId)
      if (Object.hasOwn(input, 'categoryIds')) await validateActiveCategories(prisma, input.categoryIds)
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUnique({
          where: { id: request.params.id },
          select: {
            id: true,
            stock: true,
            price: true,
            originalPrice: true,
            productType: true,
            status: true,
            variationAttributes: true,
            variants: { select: { id: true, isActive: true } },
          },
        })
        if (!existing) return null
        const productType = input.productType ?? existing.productType
        const variationAttributes = Object.hasOwn(input, 'variationAttributes')
          ? input.variationAttributes
          : existing.variationAttributes
        if (productType === 'variable') validateVariationAttributes(variationAttributes)
        if (productType === 'variable' && !Object.hasOwn(input, 'variants')
          && (existing.productType !== 'variable' || existing.variants.length === 0)) {
          const error = new Error('Add at least one variation before saving a variable product.')
          error.status = 400
          throw error
        }
        if (productType === 'simple' && input.variants?.length) {
          const error = new Error('Simple products cannot contain variations.')
          error.status = 400
          throw error
        }
        if (Object.hasOwn(input, 'variants') && productType === 'variable' && !input.variants.length) {
          const error = new Error('A variable product must retain at least one variation.')
          error.status = 400
          throw error
        }
        const effectiveStatus = input.status ?? existing.status
        const variants = Object.hasOwn(input, 'variants')
          ? validateProductVariants(input.variants, variationAttributes)
          : null
        if (productType === 'variable' && effectiveStatus === 'published') {
          const hasActiveVariant = variants
            ? variants.some((variant) => variant.isActive)
            : existing.variants.some((variant) => variant.isActive)
          if (!hasActiveVariant) {
            const error = new Error('Publish a variable product only after activating at least one variation.')
            error.status = 400
            throw error
          }
        }
        const price = input.price ?? Number(existing.price)
        const originalPrice = Object.hasOwn(input, 'originalPrice')
          ? input.originalPrice
          : existing.originalPrice === null ? null : Number(existing.originalPrice)
        if (originalPrice !== null && originalPrice < price) {
          const error = new Error('Original price must be at least the current price.')
          error.status = 400
          throw error
        }
        const fields = { ...input }
        delete fields.variants
        delete fields.categoryIds
        delete fields.stock
        const status = fields.status === undefined ? undefined : fields.status
        const data = {
          ...fields,
          ...(status === undefined ? {} : { isActive: status === 'published' }),
        }
        const product = await tx.product.update({
          where: { id: request.params.id },
          data,
          include: {
            category: { select: { id: true, name: true, slug: true } },
            categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
          },
        })
        if (Object.hasOwn(input, 'categoryIds')) await saveProductCategories(tx, product.id, input.categoryIds)
        if (Object.hasOwn(input, 'variants') && productType === 'variable') {
          await saveProductVariants(tx, product.id, variationAttributes, variants, {
            actorId: request.user.id,
            idempotencyKey,
          })
        } else if (existing.productType === 'variable' && productType === 'simple') {
          await tx.productVariant.updateMany({ where: { productId: product.id }, data: { isActive: false } })
        }
        if (productType === 'simple' && Object.hasOwn(input, 'stock') && input.stock !== existing.stock) {
          await setStockLevel(tx, {
            productId: product.id,
            quantity: input.stock,
            reason: 'manual_adjustment',
            idempotencyKey: `${idempotencyKey}:product:${product.id}`,
            actorId: request.user.id,
            note: 'Stock quantity changed in the product editor.',
          })
        }
        if (Object.hasOwn(input, 'price') && Number(existing.price) !== input.price && productType === 'simple') {
          await tx.productPriceHistory.create({
            data: { productId: product.id, price: input.price },
          })
        }
        return tx.product.findUnique({
          where: { id: product.id },
          include: {
            category: { select: { id: true, name: true, slug: true } },
            categoryAssignments: { include: { category: { select: { id: true, name: true, slug: true } } } },
            variants: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
          },
        })
      }, { isolationLevel: 'Serializable' })
      if (!updated) return sendNotFound(response)
      invalidatePublicCatalogCache()
      response.json({ data: productData(updated) })
    },

    deactivateAdminProduct: async (request, response) => {
      const product = await prisma.product.findUnique({
        where: { id: request.params.id },
        select: { id: true, isActive: true },
      })
      if (!product) return sendNotFound(response)
      const deactivated = await prisma.product.update({
        where: { id: request.params.id },
        data: { isActive: false },
        include: { category: { select: { id: true, name: true, slug: true } } },
      })
      invalidatePublicCatalogCache()
      response.json({ data: productData(deactivated) })
    },
  }
}
