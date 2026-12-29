const MOCK_IMAGE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2264%22 height=%2264%22 viewBox=%220 0 64 64%22%3E%3Crect width=%2264%22 height=%2264%22 fill=%22%23e8edf5%22/%3E%3C/svg%3E'

export const MOCK_CUSTOMER = Object.freeze({
  id: 'qa-customer-001',
  name: 'QA Customer',
  email: 'qa-customer@example.invalid',
  role: 'customer',
  phone: '+910000000001',
  registeredAt: '2026-01-01T00:00:00.000Z',
  orderCount: 1,
  totalSpent: 1548,
  lastOrderAt: '2026-01-04T00:00:00.000Z',
})

export const MOCK_ADMIN = Object.freeze({
  id: 'qa-admin-001',
  name: 'QA Administrator',
  email: 'qa-admin@example.invalid',
  role: 'admin',
})

export const MOCK_ADDRESS = Object.freeze({
  id: 'qa-address-001',
  fullName: 'QA Customer',
  phone: '+910000000001',
  line1: '100 Fictional Test Lane',
  locality: 'QA District',
  city: 'Mock City',
  state: 'Test State',
  pincode: '600001',
  landmark: null,
  isDefault: true,
  createdAt: '2026-01-01T00:00:00.000Z',
})

export const MOCK_CATEGORIES = Object.freeze([
  {
    id: 'qa-category-001',
    name: 'QA Apparel',
    slug: 'qa-apparel',
    image: MOCK_IMAGE,
    children: [{ id: 'qa-category-002', name: 'QA Shirts', slug: 'qa-shirts', image: MOCK_IMAGE, children: [] }],
  },
  { id: 'qa-category-003', name: 'QA Home', slug: 'qa-home', image: MOCK_IMAGE, children: [] },
])

export const MOCK_PRODUCTS = Object.freeze([
  {
    id: 'qa-product-001',
    slug: 'qa-cotton-shirt',
    name: 'QA Cotton Shirt',
    description: 'Fictional QA catalogue item.',
    image: MOCK_IMAGE,
    images: [MOCK_IMAGE],
    price: '₹799',
    numericPrice: 799,
    originalPrice: 999,
    original: '₹999',
    category: 'QA Apparel',
    categorySlug: 'qa-apparel',
    categories: [{ id: 'qa-category-001', name: 'QA Apparel', slug: 'qa-apparel' }],
    brand: 'QA Brand',
    rating: 4.8,
    reviewCount: 6,
    stock: 8,
    inStock: true,
    status: 'active',
    productType: 'simple',
    skuPrefix: 'QA-SHIRT',
    tags: [],
    isFeatured: true,
    isTrending: false,
    isNewArrival: true,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 'qa-product-002',
    slug: 'qa-ceramic-mug',
    name: 'QA Ceramic Mug',
    description: 'Fictional QA homeware item.',
    image: MOCK_IMAGE,
    images: [MOCK_IMAGE],
    price: '₹399',
    numericPrice: 399,
    category: 'QA Home',
    categorySlug: 'qa-home',
    categories: [{ id: 'qa-category-003', name: 'QA Home', slug: 'qa-home' }],
    brand: 'QA Brand',
    rating: 4.2,
    reviewCount: 3,
    stock: 0,
    inStock: false,
    status: 'active',
    productType: 'simple',
    skuPrefix: 'QA-MUG',
    tags: [],
    isFeatured: false,
    isTrending: true,
    isNewArrival: false,
    createdAt: '2026-01-03T00:00:00.000Z',
    updatedAt: '2026-01-03T00:00:00.000Z',
  },
])

export const MOCK_CART = Object.freeze({
  items: [{
    id: 'qa-cart-line-001',
    productId: 'qa-product-001',
    name: 'QA Cotton Shirt',
    slug: 'qa-cotton-shirt',
    price: '₹799',
    numericPrice: 799,
    quantity: 2,
    image: MOCK_IMAGE,
    stock: 8,
  }],
  itemCount: 2,
  subtotal: 1598,
})

export const MOCK_WISHLIST = Object.freeze([MOCK_PRODUCTS[0]])

export const MOCK_REVIEWS = Object.freeze([
  {
    id: 'qa-review-001',
    customerName: 'QA Customer',
    rating: 5,
    title: 'Fictional QA review',
    body: 'Mock review content for isolated frontend testing.',
    createdAt: '2026-01-02T00:00:00.000Z',
  },
])

export const MOCK_ORDER = Object.freeze({
  id: 'qa-order-001',
  orderNumber: 'QA-ORDER-001',
  customer: MOCK_CUSTOMER,
  status: 'confirmed',
  paymentStatus: 'pending',
  paymentMethod: 'online',
  shipmentStatus: 'created',
  currency: 'INR',
  subtotal: 1598,
  discount: 100,
  shipping: 50,
  total: 1548,
  items: [{
    id: 'qa-order-item-001',
    productId: 'qa-product-001',
    name: 'QA Cotton Shirt',
    productName: 'QA Cotton Shirt',
    unitPrice: 799,
    quantity: 2,
    lineTotal: 1598,
    image: MOCK_IMAGE,
  }],
  shippingAddress: MOCK_ADDRESS,
  shipment: {
    id: 'qa-shipment-001',
    status: 'created',
    courier: 'QA Mock Carrier',
    awbCode: 'QA-TRACK-001',
    createdAt: '2026-01-04T00:00:00.000Z',
    trackingUrl: null,
    error: null,
  },
  courierName: 'QA Mock Carrier',
  awbCode: 'QA-TRACK-001',
  createdAt: '2026-01-04T00:00:00.000Z',
  updatedAt: '2026-01-04T00:00:00.000Z',
})

export const MOCK_SITE_CONTENT = Object.freeze({
  footer: {
    aboutTitle: 'QA Store',
    aboutText: 'Fictional content used only in the isolated QA environment.',
    tagline: 'MOCK / QA DATA',
    quickLinksTitle: 'QA Links',
    supportLinksTitle: 'QA Support',
    contactTitle: 'QA Contact',
    quickLinks: [{ id: 'qa-home', label: 'Home', href: '/' }, { id: 'qa-about', label: 'About Us', href: '/about' }],
    supportLinks: [{ id: 'qa-faq', label: 'FAQ', href: '/faqs' }],
    addressLine1: 'Fictional QA address',
    addressLine2: 'Mock City',
    email: 'qa-support@example.invalid',
    whatsapp: '+910000000000',
  },
  policies: {
    about: { title: 'About QA Store', content: 'MOCK / QA DATA. No real business information.' },
    contact: { title: 'QA Contact', content: 'Fictional support details for isolated tests.' },
    shipping: { title: 'QA Shipping Policy', content: 'Mock shipping content.' },
    returns: { title: 'QA Returns Policy', content: 'Mock returns content.' },
    privacy: { title: 'QA Privacy Policy', content: 'Mock privacy content.' },
    terms: { title: 'QA Terms', content: 'Mock terms content.' },
    faqs: { title: 'QA FAQs', items: [{ id: 'qa-faq-001', question: 'Is this real data?', answer: 'No. This is fictional QA data.' }] },
  },
})

export const MOCK_TRACKING = Object.freeze({
  orderId: MOCK_ORDER.id,
  status: 'in_transit',
  courier: 'QA Mock Carrier',
  awbCode: 'QA-TRACK-001',
  trackingUrl: null,
  events: [{ status: 'in_transit', description: 'Mock package is in transit.', occurredAt: '2026-01-05T00:00:00.000Z' }],
})

export const MOCK_NOTIFICATIONS = Object.freeze({
  items: [{
    id: 'qa-notification-001',
    type: 'order',
    title: 'MOCK / QA DATA',
    message: 'A fictional order status notification.',
    read: false,
    createdAt: '2026-01-05T00:00:00.000Z',
  }],
  unreadCount: 1,
})
