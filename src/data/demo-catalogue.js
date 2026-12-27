import { formatPrice } from './storeUtils.js'

const T_SHIRT_IMAGE = '/uploads/image/5b5b3c39-1eff-4cd9-825b-d54705271722.webp'

export const demoCatalogueEnabled = import.meta.env?.DEV
  && import.meta.env?.VITE_DEMO_CATALOGUE === 'true'

export function isDemoProduct(product) {
  return Boolean(product?.demoOnly)
    || [product?.id, product?.productId].some((id) => typeof id === 'string' && id.startsWith('demo-'))
}

export function isDemoProductId(productId) {
  return typeof productId === 'string' && productId.startsWith('demo-')
}

function makeDemoProduct({ id, name, category, description, price, originalPrice, image = null, stock = 7 }) {
  const categorySlug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return {
    id: `demo-${id}`,
    slug: `demo-${id}`,
    name,
    category,
    categorySlug,
    description,
    image,
    numericPrice: price,
    price: formatPrice(price),
    ...(originalPrice ? { originalPrice, original: formatPrice(originalPrice) } : {}),
    stock,
    inStock: stock > 0,
    demoOnly: true,
    demoStock: stock,
    ...(originalPrice ? { badge: 'DEMO OFFER', badgeClass: 'discount', badgeEnabled: true } : {}),
  }
}

export const demoProducts = [
  makeDemoProduct({ id: 'cotton-tee', name: 'Everyday Cotton Crew T-shirt', category: 'Fashion', description: 'Soft cotton crew-neck tee for relaxed everyday wear.', price: 699, originalPrice: 999, image: T_SHIRT_IMAGE }),
  makeDemoProduct({ id: 'linen-shirt', name: 'Coastal Linen Blend Shirt', category: 'Fashion', description: 'A breathable button-front shirt with a casual tailored fit.', price: 1499 }),
  makeDemoProduct({ id: 'city-sneakers', name: 'Metro Canvas Sneakers', category: 'Fashion', description: 'Lightweight low-top canvas sneakers with a cushioned footbed.', price: 1899, originalPrice: 2399 }),
  makeDemoProduct({ id: 'weekend-tote', name: 'Weekend Market Tote', category: 'Fashion', description: 'Roomy everyday tote with reinforced handles and an inner pocket.', price: 899 }),
  makeDemoProduct({ id: 'noise-headphones', name: 'QuietHours Wireless Headphones', category: 'Electronics', description: 'Over-ear wireless headphones with adjustable listening modes.', price: 3299, originalPrice: 4299 }),
  makeDemoProduct({ id: 'desk-speaker', name: 'Pebble Desk Bluetooth Speaker', category: 'Electronics', description: 'Compact tabletop speaker for music and podcasts at home.', price: 1799 }),
  makeDemoProduct({ id: 'smart-lamp', name: 'Glowline Dimmable Desk Lamp', category: 'Electronics', description: 'Adjustable LED desk lamp with three brightness settings.', price: 1299, originalPrice: 1699 }),
  makeDemoProduct({ id: 'pocket-power', name: 'PocketCharge 10K Power Bank', category: 'Electronics', description: 'Portable 10,000 mAh power bank with USB-C charging.', price: 1599 }),
  makeDemoProduct({ id: 'wireless-mouse', name: 'MellowClick Wireless Mouse', category: 'Electronics', description: 'Quiet-click wireless mouse with a compact ergonomic shape.', price: 849, originalPrice: 1099 }),
  makeDemoProduct({ id: 'steel-bottle', name: 'Trailmark Insulated Bottle', category: 'Accessories', description: 'Reusable insulated bottle with a leak-resistant screw lid.', price: 749 }),
  makeDemoProduct({ id: 'woven-wallet', name: 'Harbor Weave Card Wallet', category: 'Accessories', description: 'Slim card wallet with stitched edges and multiple card slots.', price: 599, originalPrice: 799 }),
  makeDemoProduct({ id: 'travel-pouch', name: 'Daytrip Organiser Pouch', category: 'Accessories', description: 'Zip pouch for keeping small travel and daily essentials together.', price: 499 }),
  makeDemoProduct({ id: 'ceramic-mugs', name: 'Dawn Ceramic Mug Pair', category: 'Home & Lifestyle', description: 'Pair of glazed stoneware mugs for coffee, tea, or cocoa.', price: 799, originalPrice: 999 }),
  makeDemoProduct({ id: 'cotton-throws', name: 'Sunday Cotton Throw', category: 'Home & Lifestyle', description: 'Textured cotton throw for a sofa, reading chair, or bed.', price: 1599 }),
  makeDemoProduct({ id: 'storage-baskets', name: 'Nook Woven Storage Baskets', category: 'Home & Lifestyle', description: 'Set of two woven baskets for shelves and everyday storage.', price: 1199, originalPrice: 1499 }),
  makeDemoProduct({ id: 'planter-set', name: 'Little Grove Planter Set', category: 'Home & Lifestyle', description: 'Set of three minimal planters for indoor greenery.', price: 949, stock: 0 }),
  makeDemoProduct({ id: 'dawn-cotton-kurta', name: 'Dawn Cotton Everyday Kurta', category: 'Fashion', description: 'A breathable cotton kurta with a relaxed fit for workdays and weekends.', price: 1299, originalPrice: 1699 }),
  makeDemoProduct({ id: 'terrace-linen-trousers', name: 'Terrace Linen Blend Trousers', category: 'Fashion', description: 'Easy straight-leg trousers in a lightweight linen blend with an elastic back waist.', price: 1799 }),
  makeDemoProduct({ id: 'field-notes-overshirt', name: 'Field Notes Utility Overshirt', category: 'Fashion', description: 'A versatile cotton overshirt with practical chest pockets and a soft finish.', price: 2199, stock: 5 }),
  makeDemoProduct({ id: 'orbit-wireless-earbuds', name: 'Orbit Wireless Earbuds', category: 'Electronics', description: 'Compact wireless earbuds with touch controls and a pocket-sized charging case.', price: 2499, originalPrice: 2999 }),
  makeDemoProduct({ id: 'keynest-mechanical-keyboard', name: 'Keynest Compact Mechanical Keyboard', category: 'Electronics', description: 'A compact wired keyboard with tactile keys for a comfortable desk setup.', price: 3499 }),
  makeDemoProduct({ id: 'clearview-webcam', name: 'Clearview Full HD Webcam', category: 'Electronics', description: 'A plug-and-play Full HD webcam with a privacy cover for video calls.', price: 2299, stock: 4 }),
  makeDemoProduct({ id: 'softlanding-cushion-covers', name: 'Softlanding Cotton Cushion Covers', category: 'Home & Lifestyle', description: 'Set of two textured cotton cushion covers with concealed zips.', price: 899 }),
  makeDemoProduct({ id: 'quiet-corner-bedside-tray', name: 'Quiet Corner Bedside Tray', category: 'Home & Lifestyle', description: 'A low-profile wooden tray for keeping bedside essentials neatly together.', price: 1099, originalPrice: 1399 }),
  makeDemoProduct({ id: 'suntrail-polarised-sunglasses', name: 'Suntrail Polarised Sunglasses', category: 'Accessories', description: 'Lightweight everyday sunglasses with polarised lenses and a protective case.', price: 1399 }),
  makeDemoProduct({ id: 'crosswind-daypack', name: 'Crosswind Everyday Daypack', category: 'Accessories', description: 'A practical daypack with padded straps, a roomy main pocket, and a front organiser.', price: 1999, stock: 6 }),
  makeDemoProduct({ id: 'harbor-knit-polo', name: 'Harbor Textured Knit Polo', category: 'Fashion', description: 'A soft short-sleeve knit polo with a neat collar for smart-casual outfits.', price: 1899 }),
  makeDemoProduct({ id: 'switchyard-smart-plug', name: 'Switchyard Wi-Fi Smart Plug', category: 'Electronics', description: 'A compact Wi-Fi smart plug with app-based scheduling for compatible home devices.', price: 999, stock: 8 }),
]

function matchesSearch(product, search) {
  return !search || `${product.name} ${product.description} ${product.category}`.toLowerCase().includes(search.toLowerCase())
}

export function getDemoDiscoveryResult(discovery) {
  const categories = [...new Map(demoProducts.map((product) => [
    product.categorySlug,
    { slug: product.categorySlug, name: product.category, depth: 0 },
  ])).values()]
  const filtered = demoProducts.filter((product) => (
    matchesSearch(product, discovery.search)
    && (!discovery.category || product.categorySlug === discovery.category)
    && (discovery.minPrice === undefined || product.numericPrice >= discovery.minPrice)
    && (discovery.maxPrice === undefined || product.numericPrice <= discovery.maxPrice)
    && (!discovery.availability || (discovery.availability === 'in-stock' ? product.demoStock > 0 : product.demoStock <= 0))
    && (!discovery.rating || Number(product.rating) >= discovery.rating)
  ))
  if (discovery.sort === 'price-asc') filtered.sort((left, right) => left.numericPrice - right.numericPrice)
  if (discovery.sort === 'price-desc') filtered.sort((left, right) => right.numericPrice - left.numericPrice)
  const pageSize = 12
  const total = filtered.length
  const totalPages = Math.ceil(total / pageSize)
  const page = totalPages ? Math.min(discovery.page, totalPages) : 1
  const items = filtered.slice((page - 1) * pageSize, page * pageSize)
  const prices = demoProducts.map((product) => product.numericPrice)
  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
    filters: {
      categories,
      minPrice: Math.min(...prices),
      maxPrice: Math.max(...prices),
      stockAvailable: true,
    },
  }
}
