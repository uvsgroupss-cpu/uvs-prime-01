import {
  MOCK_ADDRESS,
  MOCK_ADMIN,
  MOCK_CART,
  MOCK_CATEGORIES,
  MOCK_CUSTOMER,
  MOCK_NOTIFICATIONS,
  MOCK_ORDER,
  MOCK_PRODUCTS,
  MOCK_REVIEWS,
  MOCK_SITE_CONTENT,
  MOCK_TRACKING,
} from '../fixtures/mock-data.js'

const MOCK_TOKEN = 'qa-only-session-token'
const MOCK_CUSTOMER_TOKEN = 'qa-only-customer-token'
const MOCK_ADMIN_TOKEN = 'qa-only-admin-token'
const pagination = (items) => ({ page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 })
const clone = (value) => structuredClone(value)

function ok(data, meta = {}) {
  return { status: 200, body: { data, ...meta } }
}

function error(status, message) {
  return { status, body: { error: { message } } }
}

function collection(items) {
  return { items: clone(items), pagination: pagination(items) }
}

function cartSnapshot(items) {
  const normalizedItems = clone(items)
  return {
    items: normalizedItems,
    itemCount: normalizedItems.reduce((count, item) => count + item.quantity, 0),
    subtotal: normalizedItems.reduce((total, item) => total + item.numericPrice * item.quantity, 0),
  }
}

function calculateMockTotals(subtotal, couponCode, deliveryMethod = 'standard') {
  const discount = couponCode ? 100 : 0
  const shipping = deliveryMethod === 'express'
    ? 100
    : subtotal - discount >= 899 ? 0 : 50
  return { subtotal, discount, shipping, total: subtotal - discount + shipping }
}

function searchTerms(value) {
  const normalized = value.toLowerCase().replace(/\bt[\s-]?shirts?\b/g, 'shirt')
  return [...new Set(normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 8)
}

function matchesSearch(product, search) {
  const fields = [product.name, product.description, product.category].map((value) => String(value || '').toLowerCase())
  return searchTerms(search).every((term) => {
    const variants = term === 'shirt' ? ['shirt', 'tshirt', 't-shirt', 't shirt'] : [term]
    return variants.some((variant) => fields.some((field) => field.includes(variant)))
  })
}

function productDetail(slug, products) {
  return products.find((product) => product.slug === slug || product.id === slug) || null
}

export function createMockApi() {
  const overrides = new Map()
  const overrideSequences = new Map()
  const state = {
    customer: clone(MOCK_CUSTOMER),
    cart: cartSnapshot(MOCK_CART.items),
    wishlist: clone(MOCK_PRODUCTS.slice(0, 1)),
    addresses: [clone(MOCK_ADDRESS)],
    products: clone(MOCK_PRODUCTS),
    categories: clone(MOCK_CATEGORIES),
    orders: [clone(MOCK_ORDER)],
    tracking: clone(MOCK_TRACKING),
    reviews: new Map([['qa-cotton-shirt', clone(MOCK_REVIEWS)]]),
    reviewPostResponses: new Map(),
    coupon: null,
    paymentOutcome: null,
    nextProductId: 1,
  }

  const handler = async (request, url) => {
    const method = request.method().toUpperCase()
    const pathname = url.pathname.replace(/^\/api/, '') || '/'
    let response
    let fixture = 'qa-default'
    const overrideKey = `${method} ${pathname}`

    if (overrideSequences.has(overrideKey)) {
      const sequence = overrideSequences.get(overrideKey)
      const override = sequence.shift()
      if (!sequence.length) overrideSequences.delete(overrideKey)
      if (Number.isFinite(override.delayMs) && override.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, override.delayMs))
      }
      return {
        status: override.status,
        body: override.status >= 400
          ? { error: { message: override.message || 'QA mock error response.' } }
          : { data: override.data, ...(override.meta ? { meta: override.meta } : {}) },
        fixture: override.fixture || 'qa-sequenced-override',
      }
    }

    if (overrides.has(overrideKey)) {
      const override = overrides.get(overrideKey)
      if (Number.isFinite(override.delayMs) && override.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, override.delayMs))
      }
      return {
        status: override.status,
        body: override.status >= 400
          ? { error: { message: override.message || 'QA mock error response.' } }
          : { data: override.data },
        fixture: override.fixture || 'qa-explicit-override',
      }
    }

    if (method === 'GET' && pathname === '/site-content') {
      fixture = 'customer-site-content'
      response = ok(clone(MOCK_SITE_CONTENT))
    } else if (method === 'GET' && pathname === '/storefront/hero') {
      fixture = 'customer-storefront-hero'
      response = ok([{
        id: 'qa-hero-001',
        image: '/qa/fixtures/mock-hero.svg',
        alt: 'Fictional QA catalogue display.',
        eyebrow: 'MOCK / QA DATA',
        title: 'QA Store',
        description: 'Fictional storefront content for isolated frontend testing.',
        note: 'MOCK / QA DATA',
        subnote: 'Fictional test fixture',
        ctaLabel: 'Shop products',
        ctaHref: '/products',
      }])
    } else if (method === 'GET' && pathname === '/storefront/brand') {
      fixture = 'customer-storefront-brand'
      response = ok({ name: 'QA Store', logoUrl: null, primaryColor: '#1e40af' })
    } else if (method === 'GET' && pathname === '/categories') {
      fixture = 'customer-categories'
      response = ok(clone(state.categories))
    } else if (method === 'GET' && pathname === '/products') {
      fixture = 'customer-products'
      response = ok(clone(state.products))
    } else if (method === 'GET' && pathname === '/products/discovery') {
      fixture = 'customer-product-discovery'
      const search = url.searchParams.get('search') || ''
      const category = url.searchParams.get('category') || ''
      let items = state.products.filter((product) => (
        (!search || matchesSearch(product, search))
        && (!category || product.categorySlug === category)
      ))
      const minimum = Number(url.searchParams.get('minPrice'))
      const maximum = Number(url.searchParams.get('maxPrice'))
      const minimumRating = Number(url.searchParams.get('rating'))
      if (url.searchParams.has('minPrice')) items = items.filter((product) => product.numericPrice >= minimum)
      if (url.searchParams.has('maxPrice')) items = items.filter((product) => product.numericPrice <= maximum)
      if (url.searchParams.get('availability') === 'in-stock') items = items.filter((product) => product.stock > 0)
      if (url.searchParams.get('availability') === 'out-of-stock') items = items.filter((product) => product.stock === 0)
      if (url.searchParams.has('rating')) items = items.filter((product) => Number(product.rating) >= minimumRating)
      const sort = url.searchParams.get('sort')
      if (sort === 'price-asc') items.sort((left, right) => left.numericPrice - right.numericPrice)
      if (sort === 'price-desc') items.sort((left, right) => right.numericPrice - left.numericPrice)
      if (!sort || sort === 'newest') items.sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
      if (sort === 'rating') items.sort((left, right) => Number(right.rating || 0) - Number(left.rating || 0))
      if (sort === 'popular') items.sort((left, right) => Number(right.isTrending) - Number(left.isTrending))
      const total = items.length
      const pageSize = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 12)))
      const page = Math.max(1, Number(url.searchParams.get('page') || 1))
      const totalPages = Math.ceil(total / pageSize)
      items = items.slice((page - 1) * pageSize, page * pageSize)
      response = ok({
        items: clone(items),
        total,
        page,
        pageSize,
        totalPages,
        filters: {
          categories: state.categories.map(({ name, slug }) => ({ name, slug, depth: 0 })),
          minPrice: 0,
          maxPrice: 5000,
          stockAvailable: true,
        },
      })
    } else if (method === 'GET' && /^\/products\/[^/]+\/related$/.test(pathname)) {
      fixture = 'customer-related-products'
      response = ok(clone(state.products.filter((product) => product.id !== pathname.split('/')[2])))
    } else if (method === 'GET' && /^\/products\/[^/]+\/reviews$/.test(pathname)) {
      fixture = 'customer-product-reviews'
      const productKey = decodeURIComponent(pathname.split('/').at(-2))
      const reviews = state.reviews.get(productKey) || []
      const page = Math.max(1, Number(url.searchParams.get('page') || 1))
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 5)))
      const items = reviews.slice((page - 1) * limit, page * limit)
      response = {
        status: 200,
        body: { data: clone(items), meta: { page, limit, total: reviews.length, pages: Math.ceil(reviews.length / limit) } },
      }
    } else if (method === 'POST' && /^\/products\/[^/]+\/reviews$/.test(pathname)) {
      const productKey = decodeURIComponent(pathname.split('/').at(-2))
      const body = request.postDataJSON() || {}
      const configured = state.reviewPostResponses.get(productKey)
      fixture = configured?.fixture || 'customer-review-submit'
      if (configured?.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, configured.delayMs))
      }
      if (configured?.status >= 400) {
        response = error(configured.status, configured.message || 'QA mock review submission failed.')
      } else if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5 || !String(body.body || '').trim()) {
        response = error(400, 'QA mock review validation failed.')
      } else {
        const review = {
          id: 'qa-review-submitted',
          customerName: MOCK_CUSTOMER.name,
          rating: body.rating,
          title: null,
          body: String(body.body).trim(),
          createdAt: '2026-01-06T00:00:00.000Z',
        }
        state.reviews.set(productKey, [...(state.reviews.get(productKey) || []), clone(review)])
        response = { status: 201, body: { data: clone(review) } }
      }
    } else if (method === 'GET' && /^\/products\/[^/]+$/.test(pathname)) {
      fixture = 'customer-product-detail'
      const product = productDetail(decodeURIComponent(pathname.split('/').at(-1)), state.products)
      response = product ? ok(clone(product)) : error(404, 'QA mock product was not found.')
    } else if (method === 'GET' && pathname === '/auth/me') {
      fixture = 'customer-authenticated-identity'
      response = ok(clone(state.customer))
    } else if (method === 'GET' && pathname === '/admin/me') {
      fixture = 'admin-identity'
      const authorization = request.headers().authorization
      response = authorization === `Bearer ${MOCK_ADMIN_TOKEN}`
        ? ok(clone(MOCK_ADMIN))
        : error(authorization ? 403 : 401, 'QA mock role is not authorized.')
    } else if (method === 'POST' && ['/auth/login', '/auth/register'].includes(pathname)) {
      fixture = pathname === '/auth/register' ? 'customer-registration-success' : 'customer-login-success'
      const body = request.postDataJSON() || {}
      if (pathname === '/auth/register') {
        state.customer = {
          ...clone(MOCK_CUSTOMER),
          id: 'qa-customer-registered',
          name: body.name || MOCK_CUSTOMER.name,
          email: body.email || MOCK_CUSTOMER.email,
          orderCount: 0,
          totalSpent: 0,
          lastOrderAt: null,
        }
      } else if (body.email) {
        state.customer = { ...state.customer, email: body.email }
      }
      response = ok({ user: clone(state.customer), token: MOCK_CUSTOMER_TOKEN })
    } else if (method === 'POST' && pathname === '/auth/admin-login') {
      fixture = 'admin-login-success'
      response = ok({ user: clone(MOCK_ADMIN), token: MOCK_ADMIN_TOKEN })
    } else if (method === 'POST' && ['/auth/forgot-password', '/auth/admin-forgot-password'].includes(pathname)) {
      fixture = pathname === '/auth/admin-forgot-password' ? 'admin-password-reset-request' : 'customer-password-reset-request'
      response = ok({ message: 'QA mock reset instructions prepared.' })
    } else if (method === 'POST' && pathname === '/auth/reset-password') {
      fixture = 'customer-password-reset'
      response = ok({ message: 'QA mock password reset completed.' })
    } else if (method === 'POST' && pathname === '/auth/logout') {
      fixture = 'customer-logout'
      response = ok({ message: 'QA mock session ended.' })
    } else if (method === 'GET' && pathname === '/cart') {
      fixture = 'customer-cart'
      response = ok(clone(state.cart))
    } else if (method === 'GET' && pathname === '/wishlist') {
      fixture = 'customer-wishlist'
      response = ok(clone(state.wishlist))
    } else if (method === 'GET' && pathname === '/addresses') {
      fixture = 'customer-addresses'
      response = ok(clone(state.addresses))
    } else if (method === 'POST' && pathname === '/addresses') {
      fixture = 'customer-address-create'
      const body = request.postDataJSON() || {}
      const address = { ...clone(MOCK_ADDRESS), ...body, id: 'qa-address-created' }
      state.addresses.push(address)
      response = ok(clone(address))
    } else if (method === 'PUT' && /^\/addresses\/[^/]+$/.test(pathname)) {
      fixture = 'customer-address-update'
      const body = request.postDataJSON() || {}
      const id = pathname.split('/').at(-1)
      const address = { ...clone(MOCK_ADDRESS), ...body, id }
      state.addresses = state.addresses.map((item) => item.id === id ? address : item)
      response = ok(clone(address))
    } else if (method === 'DELETE' && /^\/addresses\/[^/]+$/.test(pathname)) {
      fixture = 'customer-address-delete'
      state.addresses = state.addresses.filter((item) => item.id !== pathname.split('/').at(-1))
      response = { status: 204, body: null }
    } else if (method === 'POST' && /^\/addresses\/[^/]+\/default$/.test(pathname)) {
      fixture = 'customer-address-default'
      const id = pathname.split('/').at(-2)
      state.addresses = state.addresses.map((item) => ({ ...item, isDefault: item.id === id }))
      response = ok(state.addresses.find((item) => item.id === id) || clone(MOCK_ADDRESS))
    } else if (method === 'GET' && pathname === '/orders') {
      fixture = 'customer-order-history'
      const items = clone(state.orders)
      response = { status: 200, body: { data: items, meta: { page: 1, pages: 1, total: items.length, limit: 12 } } }
    } else if (method === 'GET' && /^\/orders\/[^/]+\/invoice$/.test(pathname)) {
      fixture = 'customer-order-invoice'
      const orderId = decodeURIComponent(pathname.split('/').at(-2))
      const order = state.orders.find((item) => item.id === orderId)
      response = order
        ? {
          status: 200,
          body: '%PDF-1.4\n% QA-only invoice download fixture\n%%EOF\n',
          contentType: 'application/pdf',
          headers: { 'content-disposition': `attachment; filename="UVS-Prime-Invoice-${order.orderNumber}.pdf"` },
        }
        : error(404, 'QA mock order was not found.')
    } else if (method === 'GET' && /^\/orders\/[^/]+\/tracking$/.test(pathname)) {
      fixture = 'customer-order-tracking'
      const orderId = decodeURIComponent(pathname.split('/').at(-2))
      const order = state.orders.find((item) => item.id === orderId)
      response = order
        ? ok({ ...clone(state.tracking), orderId })
        : error(404, 'QA mock order was not found.')
    } else if (method === 'GET' && /^\/orders\/[^/]+$/.test(pathname)) {
      fixture = 'customer-order-detail'
      const orderId = decodeURIComponent(pathname.split('/').at(-1))
      const order = state.orders.find((item) => item.id === orderId)
      response = order ? ok(clone(order)) : error(404, 'QA mock order was not found.')
    } else if (method === 'GET' && pathname === '/notifications') {
      fixture = 'customer-notifications'
      response = ok(clone(MOCK_NOTIFICATIONS))
    } else if (method === 'PATCH' && /^\/notifications\/[^/]+\/read$/.test(pathname)) {
      fixture = 'customer-notification-read'
      response = ok({ ...clone(MOCK_NOTIFICATIONS.items[0]), read: true })
    } else if (method === 'POST' && pathname === '/notifications/read-all') {
      fixture = 'customer-notifications-read-all'
      response = ok({ unreadCount: 0 })
    } else if (method === 'POST' && pathname === '/coupons/validate') {
      fixture = 'customer-coupon-validation'
      const code = String(request.postDataJSON()?.code || '').toUpperCase()
      response = code === 'QA10'
        ? ok({ code, ...calculateMockTotals(state.cart.subtotal, code) })
        : error(400, 'QA mock coupon is invalid.')
    } else if (method === 'POST' && pathname === '/shipping/calculate') {
      fixture = 'customer-shipping-calculation'
      const body = request.postDataJSON() || {}
      response = ok({
        ...calculateMockTotals(state.cart.subtotal, body.couponCode, body.deliveryMethod),
        serviceability: { configured: true, serviceable: !body.pincode || body.pincode === '600001' },
      })
    } else if (method === 'GET' && pathname === '/shipping/serviceability') {
      fixture = 'customer-shipping-serviceability'
      response = ok({ configured: true, serviceable: url.searchParams.get('pincode') === '600001', message: 'QA mock serviceability response.' })
    } else if (method === 'GET' && pathname === '/checkout/options') {
      fixture = 'customer-checkout-options'
      response = ok({
        onlinePaymentAvailable: true,
        codAvailable: false,
        codUnavailableReason: 'Cash on Delivery is unavailable because its fee is not configured.',
        freeShippingThreshold: 899,
        shippingMethods: ['standard', 'express'],
        courierMethods: ['manual'],
        paymentMethods: ['online'],
        shippingFees: { standard: 50, express: 100 },
      })
    } else if (method === 'POST' && pathname === '/orders') {
      const body = request.postDataJSON() || {}
      const paymentMethod = body.paymentMethod || 'cod'
      fixture = `customer-order-create-${paymentMethod}`
      const totals = calculateMockTotals(state.cart.subtotal, body.couponCode, body.deliveryMethod)
      const order = {
        ...clone(state.orders[0]),
        ...totals,
        userId: state.customer.id,
        customer: { ...clone(state.customer) },
        contactEmail: state.customer.email,
        paymentMethod,
        paymentStatus: 'pending',
        status: paymentMethod === 'cod' ? 'confirmed' : 'payment_pending',
        couponCode: body.couponCode || null,
        deliveryMethod: body.deliveryMethod || 'standard',
        items: state.cart.items.map((item) => ({
          id: item.id,
          productId: item.productId,
          productName: item.name,
          unitPrice: item.numericPrice,
          quantity: item.quantity,
          lineTotal: item.numericPrice * item.quantity,
          image: item.image,
          variantAttributes: item.variantAttributes,
        })),
        shippingAddress: clone(state.addresses.find((address) => address.id === body.addressId) || MOCK_ADDRESS),
      }
      state.orders[0] = order
      response = ok({
        order: clone(order),
        payment: { provider: 'mock', attemptId: 'qa-payment-001', orderNumber: state.orders[0].orderNumber, amount: state.orders[0].total * 100 },
      })
    } else if (method === 'POST' && /^\/orders\/[^/]+\/payment\/retry$/.test(pathname)) {
      fixture = 'customer-payment-retry'
      response = ok({ payment: { provider: 'mock', attemptId: 'qa-payment-001', amount: 1548, currency: 'INR' } })
    } else if (method === 'POST' && /^\/orders\/[^/]+\/payment\/mock-result$/.test(pathname)) {
      const outcome = request.postDataJSON()?.outcome || 'pending'
      fixture = `customer-payment-${outcome}`
      const orderId = decodeURIComponent(pathname.split('/')[2])
      const paymentStatus = { success: 'paid', failure: 'failed', cancelled: 'cancelled', pending: 'pending' }[outcome] || 'pending'
      state.orders = state.orders.map((order) => order.id === orderId
        ? { ...order, paymentStatus, status: outcome === 'success' ? 'confirmed' : 'payment_pending' }
        : order)
      response = ok(clone(state.orders.find((order) => order.id === orderId) || state.orders[0]))
    } else if (method === 'POST' && /^\/orders\/[^/]+\/payment\/(verify|failure)$/.test(pathname)) {
      fixture = pathname.endsWith('/verify') ? 'customer-payment-verification-mock' : 'customer-payment-failure-mock'
      response = ok(clone(state.orders[0]))
    } else if (method === 'POST' && /^\/orders\/[^/]+\/cancellation-request$/.test(pathname)) {
      fixture = 'customer-order-cancellation-request'
      response = ok({ id: 'qa-cancel-request', status: 'requested' })
    } else if (method === 'POST' && /^\/orders\/[^/]+\/return-request$/.test(pathname)) {
      fixture = 'customer-order-return-request'
      response = ok({ id: 'qa-return-request', status: 'requested' })
    } else if (method === 'POST' && /^\/orders\/[^/]+\/shipment\/retry$/.test(pathname)) {
      fixture = 'customer-shipment-retry-mock'
      response = ok(clone(MOCK_TRACKING))
    } else if (method === 'PATCH' && /^\/cart\/items\/[^/]+$/.test(pathname)) {
      fixture = 'customer-cart-update'
      const quantity = Number(request.postDataJSON()?.quantity)
      const itemId = decodeURIComponent(pathname.split('/').at(-1))
      state.cart = cartSnapshot(state.cart.items.map((item) => item.id === itemId ? { ...item, quantity } : item))
      response = ok(clone(state.cart))
    } else if (method === 'POST' && pathname === '/cart/items') {
      fixture = 'customer-cart-add'
      const body = request.postDataJSON() || {}
      const product = state.products.find((item) => item.id === body.productId)
      if (!product) {
        response = error(404, 'QA mock product was not found.')
      } else {
        const variant = body.variantId
          ? product.variants?.find((item) => item.id === body.variantId && item.isActive)
          : null
        if (body.variantId && !variant) {
          response = error(404, 'QA mock product variant was not found.')
          return {
            status: response.status,
            body: response.body,
            fixture,
            ...(response.contentType ? { contentType: response.contentType } : {}),
            ...(response.headers ? { headers: response.headers } : {}),
          }
        }
        const existing = state.cart.items.find((item) => (
          item.productId === body.productId && (item.variantId || null) === (body.variantId || null)
        ))
        const nextItems = existing
          ? state.cart.items.map((item) => item.id === existing.id ? { ...item, quantity: item.quantity + Number(body.quantity || 1) } : item)
          : [...state.cart.items, {
            id: `qa-cart-line-${state.cart.items.length + 1}`,
            productId: product.id,
            ...(body.variantId ? { variantId: body.variantId } : {}),
            name: product.name,
            numericPrice: variant?.price ?? product.numericPrice,
            image: variant?.image || product.image,
            ...(variant?.attributes ? {
              variantAttributes: variant.attributes,
              variantLabel: Object.values(variant.attributes).join(' / '),
            } : {}),
            quantity: Number(body.quantity || 1),
            stock: variant?.stock ?? product.stock,
          }]
        state.cart = cartSnapshot(nextItems)
        response = ok(clone(state.cart))
      }
    } else if (method === 'DELETE' && /^\/cart\/items\/[^/]+$/.test(pathname)) {
      fixture = 'customer-cart-remove'
      const itemId = decodeURIComponent(pathname.split('/').at(-1))
      state.cart = cartSnapshot(state.cart.items.filter((item) => item.id !== itemId))
      response = ok(clone(state.cart))
    } else if (method === 'DELETE' && pathname === '/cart') {
      fixture = 'customer-cart-clear'
      state.cart = cartSnapshot([])
      response = ok(clone(state.cart))
    } else if (['POST', 'DELETE'].includes(method) && /^\/wishlist\/[^/]+$/.test(pathname)) {
      fixture = method === 'POST' ? 'customer-wishlist-add' : 'customer-wishlist-remove'
      const productId = decodeURIComponent(pathname.split('/').at(-1))
      const product = state.products.find((item) => item.id === productId)
      if (method === 'POST' && product && !state.wishlist.some((item) => item.id === productId)) {
        state.wishlist.push(clone(product))
      } else if (method === 'DELETE') {
        state.wishlist = state.wishlist.filter((item) => item.id !== productId)
      }
      response = ok(clone(state.wishlist))
    } else if (method === 'GET' && pathname === '/admin/dashboard') {
      fixture = 'admin-dashboard'
      response = ok({
        summary: { totalOrders: 1, todaysOrders: 1, pendingOrders: 1, totalProducts: 2, activeProducts: 2, totalCustomers: 1, lowStockProducts: 1, totalRevenue: 0 },
        recentOrders: clone(state.orders),
        lowStockProducts: clone(state.products.slice(0, 1)),
      })
    } else {
      response = await adminResponse(method, pathname, request, url, state)
      if (response) fixture = response.fixture
    }

    if (!response) return null
    return {
      status: response.status,
      body: response.body,
      fixture,
      ...(response.contentType ? { contentType: response.contentType } : {}),
      ...(response.headers ? { headers: response.headers } : {}),
    }
  }
  handler.setOverride = (method, path, response) => {
    overrides.set(`${method.toUpperCase()} ${path}`, response)
  }
  handler.setOverrideSequence = (method, path, responses) => {
    overrideSequences.set(`${method.toUpperCase()} ${path}`, [...responses])
  }
  handler.setOrder = (order) => {
    state.orders = order ? [clone(order)] : []
  }
  handler.setTracking = (tracking) => {
    state.tracking = clone(tracking)
  }
  handler.setReviews = (productKey, reviews) => {
    state.reviews.set(productKey, clone(reviews))
  }
  handler.setReviewPostResponse = (productKey, response) => {
    state.reviewPostResponses.set(productKey, { ...response })
  }
  handler.setProducts = (products) => {
    state.products = clone(products)
  }
  handler.setCart = (cart) => {
    state.cart = cartSnapshot(Array.isArray(cart) ? cart : cart.items)
  }
  return handler
}

async function adminResponse(method, path, request, url, state) {
  const collectionItems = {
    '/admin/orders': state.orders,
    '/admin/customers': [MOCK_CUSTOMER],
    '/admin/products': state.products,
    '/admin/categories': state.categories,
    '/admin/coupons': [{ id: 'qa-coupon-001', code: 'QA10', type: 'fixed', value: 100, minOrderAmount: 500, maxDiscount: null, usageLimit: 10, usageCount: 0, isActive: true, expiresAt: '2027-01-01T00:00:00.000Z', createdAt: '2026-01-02T00:00:00.000Z' }],
    '/admin/reviews': [{ id: 'qa-review-001', productId: 'qa-product-001', product: { id: 'qa-product-001', name: 'QA Cotton Shirt' }, customer: { id: 'qa-customer-001', name: 'QA Customer' }, rating: 5, title: 'Fictional QA review', body: 'Mock review content.', status: 'pending', createdAt: '2026-01-02T00:00:00.000Z' }],
    '/admin/payments': [{ id: 'qa-payment-001', orderId: 'qa-order-001', orderNumber: 'QA-ORDER-001', provider: 'mock', paymentStatus: 'pending', paymentMethod: 'online', amount: 1548, currency: 'INR', updatedAt: '2026-01-04T00:00:00.000Z' }],
    '/admin/shipping': [{ id: 'qa-shipment-001', orderId: 'qa-order-001', orderNumber: 'QA-ORDER-001', status: 'created', courierName: 'QA Mock Carrier', awbCode: 'QA-TRACK-001' }],
    '/admin/inventory': state.products,
    '/admin/brands': [{ id: 'qa-brand-001', name: 'QA Brand', slug: 'qa-brand' }],
    '/admin/tags': [{ id: 'qa-tag-001', name: 'QA Tag', slug: 'qa-tag' }],
  }
  const collectionPath = Object.keys(collectionItems).find((candidate) => path === candidate)
  let data
  let fixture = `admin-${path.split('/')[2] || 'response'}`

  if (method === 'GET' && path === '/admin/shipping/providers') {
    data = {
      shiprocketEnabled: false, manualCourierEnabled: true, providerMode: 'mock',
      shiprocketConfigurationReady: false, manualCourierReady: true, readinessIssues: [],
    }
  } else if (method === 'GET' && path === '/admin/shipping/policies') {
    data = {
      policy: { version: 1, rules: [{ regionCode: 'IN:*', standardFee: 99, expressFee: null, freeShippingThreshold: null }] },
      overrideVendorPolicies: false,
    }
  } else if (method === 'GET' && path === '/admin/shipping/vendor-shipments') {
    data = { items: [], pagination: pagination([]) }
  } else if (method === 'GET' && collectionPath) {
    data = collection(collectionItems[collectionPath])
    if (collectionPath === '/admin/payments') {
      data.summary = {
        totalCollectedRevenue: 1548,
        onlinePaidOrders: 0,
        codOrders: 0,
        pendingPayments: 1,
        failedPaymentAttempts: 0,
        refundedCancelled: 0,
        providerMode: 'Mock',
        providerAvailable: false,
      }
    }
  } else if (method === 'GET' && path === '/admin/payment-reconciliation') {
    data = {
      environment: 'test',
      attempts: [],
      events: [],
      callbackConflicts: [],
    }
    fixture = 'admin-payment-reconciliation'
  } else if (method === 'GET' && path === '/admin/email-outcome-review') {
    data = { items: [], pagination: pagination([]) }
    fixture = 'admin-email-outcome-review'
  } else if (method === 'GET' && path === '/admin/outbox-manual-review') {
    data = { items: [], pagination: pagination([]) }
    fixture = 'admin-outbox-manual-review'
  } else if (method === 'GET' && path === '/admin/orders/lifecycle-requests') {
    data = { cancellations: [], returns: [], refunds: [] }
  } else if (method === 'GET' && path === '/admin/products/categories') {
    data = clone(state.categories)
  } else if (method === 'GET' && path === '/admin/categories/options') {
    data = clone(state.categories)
  } else if (method === 'GET' && path === '/admin/product-taxonomies/brand') {
    data = [{ id: 'qa-brand-001', name: 'QA Brand', slug: 'qa-brand' }]
  } else if (method === 'GET' && path === '/admin/product-taxonomies/tag') {
    data = []
  } else if (method === 'GET' && path === '/admin/attributes') {
    data = []
  } else if (method === 'GET' && path === '/admin/attributes/qa-size/terms') {
    data = {
      attribute: { id: 'qa-attribute-001', name: 'QA Size', slug: 'qa-size', type: 'Select' },
      terms: [],
    }
  } else if (method === 'GET' && path === '/admin/product-attributes') {
    data = []
  } else if (method === 'GET' && path === '/admin/inventory-movements') {
    data = collection([])
  } else if (method === 'GET' && path === '/admin/reviews/products') {
    data = clone(state.products)
  } else if (method === 'GET' && path === '/admin/storefront') {
    data = { heroSlides: [], settings: {} }
  } else if (method === 'GET' && path === '/admin/settings') {
    data = { payment: {}, shipping: {}, store: {}, checkout: { onlinePaymentMode: 'mock', onlinePaymentAvailable: true, codAvailable: true } }
  } else if (method === 'GET' && path === '/admin/site-content') {
    data = clone(MOCK_SITE_CONTENT)
  } else if (method === 'GET' && path === '/admin/settings/brand') {
    data = { storeName: 'MOCK QA STORE', logoUrl: null }
  } else if (method === 'GET' && path === '/admin/media/storage') {
    data = { configured: false, provider: 'local-qa-mock', limits: { image: 10 * 1024 * 1024, video: 100 * 1024 * 1024 } }
  } else if (method === 'GET' && path === '/admin/media') {
    data = collection([])
  } else if (method === 'GET' && path === '/admin/analytics') {
    data = {
      summary: {
        revenue: 1548,
        revenueOrders: 1,
        totalOrders: 1,
        cancelledOrders: 0,
        averageOrderValue: 1548,
        productsSold: 2,
        newCustomers: 1,
        customersWithOrders: 1,
        repeatCustomers: 0,
        paidOrders: 0,
        onlineOrders: 1,
        codOrders: 0,
        paidAmount: 0,
        pendingAmount: 1548,
        failedPayments: 0,
        couponOrders: 1,
        couponDiscount: 100,
        mostUsedCoupon: { code: 'QA10', orders: 1 },
      },
      inventory: { activeProducts: 2, lowStockProducts: 1, outOfStockProducts: 1, lowStockThreshold: 5 },
      orderStatuses: [{ status: 'confirmed', count: 1 }],
      products: [{ id: 'qa-product-001', name: 'QA Cotton Shirt', units: 2, revenue: 1598 }],
      trend: [{ date: '2026-01-04', revenue: 1548, orders: 1 }],
      categories: { available: false, items: [] },
      period: { startDate: '2026-01-01', endDate: '2026-01-07' },
      orders: [clone(state.orders[0])],
    }
  } else if (method === 'GET' && path === '/admin/gst-reports') {
    data = {
      rows: [],
      summary: { totalSales: 0, orderCount: 0, taxableSales: 0, totalGst: 0, unavailableTaxItems: 0 },
      period: { startDate: '2026-01-01', endDate: '2026-01-31' },
      pagination: pagination([]),
      limitations: ['Mock report only; no backend accounting data is included.'],
    }
  } else if (method === 'GET' && path === '/admin/gst-reports.xlsx') {
    return { fixture: 'admin-gst-export-mock', status: 200, body: { data: { fileName: 'qa-gst-report.xlsx' } } }
  } else if (method === 'GET' && /^\/admin\/orders\/[^/]+$/.test(path)) {
    const orderId = decodeURIComponent(path.split('/').at(-1))
    data = clone(state.orders.find((order) => order.id === orderId) || MOCK_ORDER)
  } else if (method === 'GET' && /^\/admin\/customers\/[^/]+$/.test(path)) {
    data = {
      ...clone(MOCK_CUSTOMER),
      addresses: [clone(MOCK_ADDRESS)],
      orders: [clone(state.orders[0] || MOCK_ORDER)],
    }
  } else if (method === 'GET' && /^\/admin\/products\/[^/]+$/.test(path)) {
    const productId = decodeURIComponent(path.split('/').at(-1))
    const product = state.products.find((item) => item.id === productId)
    if (!product) {
      return { fixture: 'admin-product-not-found', status: 404, body: { error: { message: 'QA mock product was not found.' } } }
    }
    data = clone(product)
  } else if (method === 'PATCH' && /^\/admin\/orders\/[^/]+\/status$/.test(path)) {
    const orderId = decodeURIComponent(path.split('/')[3])
    const status = request.postDataJSON()?.status
    const order = state.orders.find((item) => item.id === orderId)
    if (!order) {
      return { fixture: 'admin-order-not-found', status: 404, body: { error: { message: 'QA mock order was not found.' } } }
    }
    order.status = status || order.status
    data = clone(order)
    fixture = 'admin-order-status-update'
  } else if (method === 'POST' && path === '/admin/products') {
    const input = request.postDataJSON() || {}
    const status = input.status || (input.isActive ? 'published' : 'draft')
    const product = {
      ...clone(input),
      id: `qa-product-created-${String(state.nextProductId).padStart(3, '0')}`,
      status,
      isActive: status === 'published',
      createdAt: '2026-01-06T00:00:00.000Z',
      updatedAt: '2026-01-06T00:00:00.000Z',
    }
    state.nextProductId += 1
    state.products.push(product)
    data = clone(product)
    fixture = 'admin-product-create'
  } else if (method === 'PATCH' && /^\/admin\/products\/[^/]+$/.test(path)) {
    const productId = decodeURIComponent(path.split('/').at(-1))
    const existing = state.products.find((item) => item.id === productId)
    if (!existing) {
      return { fixture: 'admin-product-not-found', status: 404, body: { error: { message: 'QA mock product was not found.' } } }
    }
    const input = request.postDataJSON() || {}
    const product = {
      ...existing,
      ...clone(input),
      id: productId,
      status: input.status || existing.status || (input.isActive ? 'published' : 'draft'),
      createdAt: existing.createdAt,
      updatedAt: '2026-01-07T00:00:00.000Z',
    }
    product.isActive = product.status === 'published'
    state.products = state.products.map((item) => item.id === productId ? product : item)
    data = clone(product)
    fixture = 'admin-product-update'
  } else if (method === 'GET' && /^\/admin\/categories\/[^/]+$/.test(path)) {
    data = clone(state.categories[0])
  } else if (method === 'GET' && /^\/admin\/coupons\/[^/]+$/.test(path)) {
    data = { id: 'qa-coupon-001', code: 'QA10', status: 'active', discountType: 'fixed', discountValue: 100 }
  } else if (method === 'GET' && path === '/admin/me') {
    data = clone(MOCK_ADMIN)
  } else if (method === 'PATCH' && path === '/auth/me') {
    data = { ...clone(MOCK_CUSTOMER), ...(request.postDataJSON() || {}) }
    fixture = 'customer-profile-update'
  } else if (['PATCH', 'PUT'] .includes(method) && path === '/auth/admin/account') {
    data = clone(MOCK_ADMIN)
    fixture = 'admin-account-update'
  } else if (method === 'POST' && path === '/auth/admin/change-password') {
    data = { message: 'QA mock password update.' }
    fixture = 'admin-password-update'
  } else if (method === 'POST' && path === '/auth/change-password') {
    data = { message: 'QA mock password update.' }
    fixture = 'customer-password-update'
  } else if (isDeclaredAdminMutation(method, path)) {
    const entity = path.split('/')[2]
    data = entity === 'orders' ? clone(state.orders[0]) : entity === 'products' ? clone(state.products[0]) : { id: 'qa-mutation-001', status: 'mocked' }
    fixture = `admin-${entity}-mutation`
  } else {
    return null
  }

  return { fixture, status: 200, body: { data } }
}

function isDeclaredAdminMutation(method, path) {
  const routes = [
    ['POST', /^\/admin\/products$/],
    ['PATCH', /^\/admin\/products\/[^/]+$/],
    ['DELETE', /^\/admin\/products\/[^/]+$/],
    ['POST', /^\/admin\/categories$/],
    ['PATCH', /^\/admin\/categories\/[^/]+$/],
    ['DELETE', /^\/admin\/categories\/[^/]+$/],
    ['POST', /^\/admin\/(?:brands|tags|attributes|product-attributes)$/],
    ['PATCH', /^\/admin\/(?:brands|tags|attributes|product-attributes)\/[^/]+$/],
    ['DELETE', /^\/admin\/(?:brands|tags|attributes|product-attributes)\/[^/]+$/],
    ['POST', /^\/admin\/attributes\/[^/]+\/terms(?:\/bulk-delete)?$/],
    ['DELETE', /^\/admin\/attributes\/[^/]+\/terms\/[^/]+$/],
    ['PATCH', /^\/admin\/attributes\/[^/]+\/terms\/reorder$/],
    ['POST', /^\/admin\/coupons$/],
    ['PATCH', /^\/admin\/coupons\/[^/]+$/],
    ['DELETE', /^\/admin\/coupons\/[^/]+$/],
    ['PATCH', /^\/admin\/reviews\/[^/]+\/status$/],
    ['PATCH', /^\/admin\/orders\/[^/]+\/(?:status|shipping)$/],
    ['PATCH', /^\/admin\/inventory\/[^/]+$/],
    ['PATCH', /^\/admin\/media\/[^/]+$/],
    ['PATCH', /^\/admin\/storefront\/hero\/[^/]+$/],
    ['PUT', /^\/admin\/site-content$/],
    ['PATCH', /^\/admin\/settings\/(?:brand|shipping|payment|store|checkout)$/],
  ]
  return routes.some(([allowedMethod, route]) => method === allowedMethod && route.test(path))
}

export const MOCK_SESSION_TOKEN = MOCK_TOKEN
