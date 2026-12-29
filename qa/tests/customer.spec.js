import { test, expect } from '../support/isolated-test.js'
import { MOCK_PRODUCTS } from '../fixtures/mock-data.js'

const PRODUCT_IMAGE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22/%3E'
const PRODUCT_DETAIL_IMAGE = `${PRODUCT_IMAGE}#product-detail`
const RED_VARIANT_IMAGE = `${PRODUCT_IMAGE}#red-front`
const RED_VARIANT_DETAIL_IMAGE = `${PRODUCT_IMAGE}#red-detail`
const BLUE_VARIANT_IMAGE = `${PRODUCT_IMAGE}#blue-front`
const BLUE_VARIANT_DETAIL_IMAGE = `${PRODUCT_IMAGE}#blue-detail`

function discoveryResponse(items) {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 12,
    totalPages: items.length ? 1 : 0,
    filters: {
      categories: [
        { name: 'QA Apparel', slug: 'qa-apparel', depth: 0 },
        { name: 'QA Home', slug: 'qa-home', depth: 0 },
      ],
      minPrice: 0,
      maxPrice: 5000,
      stockAvailable: true,
    },
  }
}

function variableProduct(overrides = {}) {
  return {
    id: 'qa-variable-shirt',
    slug: 'qa-variable-shirt',
    name: 'QA Variable Shirt',
    description: 'Fictional variable QA product.',
    image: PRODUCT_IMAGE,
    gallery: [PRODUCT_DETAIL_IMAGE],
    images: [PRODUCT_IMAGE, PRODUCT_DETAIL_IMAGE],
    numericPrice: 799,
    originalPrice: 999,
    stock: 8,
    inStock: true,
    productType: 'variable',
    variationAttributes: [{ name: 'Color', values: ['Red', 'Blue'], variation: true }],
    variants: [
      {
        id: 'qa-red-variant',
        sku: 'QA-RED',
        attributes: { Color: 'Red' },
        price: 799,
        originalPrice: null,
        stock: 4,
        image: RED_VARIANT_IMAGE,
        gallery: [RED_VARIANT_DETAIL_IMAGE],
        isActive: true,
      },
      {
        id: 'qa-blue-variant',
        sku: 'QA-BLUE',
        attributes: { Color: 'Blue' },
        price: 899,
        originalPrice: null,
        stock: 3,
        image: BLUE_VARIANT_IMAGE,
        gallery: [BLUE_VARIANT_DETAIL_IMAGE],
        isActive: true,
      },
    ],
    ...overrides,
  }
}

test('C01 homepage, global navigation, categories, and footer use mock content', async ({ qa }) => {
  await qa.goto('/')
  await expect(qa.page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await expect(qa.page.getByRole('button', { name: /categories \+/i })).toHaveCount(0)
  const categoryTrigger = qa.page.getByRole('button', { name: 'Categories', exact: true })
  await categoryTrigger.click()
  const categoryDropdown = qa.page.locator('#category-dropdown-menu')
  const categoryList = categoryDropdown.getByRole('navigation', { name: 'Browse product categories' })
  await expect(categoryDropdown).toBeVisible()
  await expect(categoryList.getByRole('button', { name: 'QA Apparel', exact: true })).toBeVisible()
  await expect(categoryList.getByRole('button', { name: 'QA Shirts', exact: true })).toBeVisible()
  await qa.page.getByRole('heading', { level: 1 }).first().click()
  await expect(categoryDropdown).toBeHidden()
  await categoryTrigger.click()
  await qa.page.keyboard.press('Escape')
  await expect(categoryDropdown).toBeHidden()
  await expect(qa.page.getByText('Fictional content used only in the isolated QA environment.')).toBeVisible()
  await qa.expectRequest('GET', '/categories')
  await qa.expectRequest('GET', '/site-content')
  await qa.goto('/products')
  await qa.page.getByRole('button', { name: 'Categories', exact: true }).click()
  const listingCategoryDropdown = qa.page.locator('#category-dropdown-menu')
  await listingCategoryDropdown.getByRole('button', { name: 'QA Home', exact: true }).click()
  await expect(qa.page).toHaveURL(/\/products\?category=qa-home/)
  await expect(qa.page.getByRole('heading', { name: 'QA Home', exact: true })).toBeVisible()

  await qa.page.setViewportSize({ width: 390, height: 844 })
  await qa.goto('/')
  const mobileSearch = qa.page.locator('.search-form')
  await expect(mobileSearch).toBeVisible()
  await expect(mobileSearch.getByRole('button', { name: 'Categories' })).toHaveCount(0)
  await expect(qa.page.locator('#category-dropdown-menu')).toBeHidden()
  const mobileSearchBox = await mobileSearch.boundingBox()
  expect(mobileSearchBox?.width).toBeGreaterThan(300)
  await categoryTrigger.click()
  const categoryDrawer = qa.page.getByRole('dialog', { name: 'Shop by category' })
  await expect(categoryDrawer).toBeVisible()
  await expect(categoryDrawer.getByRole('button', { name: 'QA Apparel', exact: true })).toBeVisible()
  await qa.page.getByRole('button', { name: 'Close categories' }).click()
  await expect(categoryDrawer).toBeHidden()
  await categoryTrigger.click()
  await qa.page.keyboard.press('Escape')
  await expect(categoryDrawer).toBeHidden()
})

test('C02 header search submits a fixture-backed product query', async ({ qa }) => {
  await qa.goto('/')
  const search = qa.page.getByRole('combobox', { name: 'Search products and categories' })
  await search.fill('cotton')
  await qa.page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(qa.page).toHaveURL(/\/products\?search=cotton/)
  await expect(qa.page.getByRole('heading', { name: /search results for/i })).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.expectRequest('GET', '/products/discovery')
})

test('C02a search handles Enter, case, whitespace, category matches, and punctuation', async ({ qa }) => {
  await qa.goto('/')
  const search = qa.page.getByRole('combobox', { name: 'Search products and categories' })

  await search.fill('  COTTON  ')
  await search.press('Enter')
  await expect(qa.page).toHaveURL(/\/products\?search=COTTON$/)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()

  await search.fill('Home')
  await search.press('Enter')
  await expect(qa.page).toHaveURL(/\/products\?search=Home$/)
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt')).toHaveCount(0)

  await search.fill('QA + Cotton?!')
  await search.press('Enter')
  await expect(qa.page).toHaveURL(/\/products\?search=QA\+%2B\+Cotton%3F%21$/)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await expect(qa.page.getByText('QA Ceramic Mug')).toHaveCount(0)
})

test('C02b search clear and browser history keep the URL and results in sync', async ({ qa }) => {
  await qa.goto('/products?search=cotton')
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  const searchForm = qa.page.locator('.search-form')
  await searchForm.getByRole('button', { name: 'Clear search' }).click()
  await expect(qa.page).toHaveURL(/\/products$/)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()

  const search = qa.page.getByRole('combobox', { name: 'Search products and categories' })
  await search.fill('mug')
  await search.press('Enter')
  await expect(qa.page).toHaveURL(/\/products\?search=mug$/)
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
  await qa.page.goBack()
  await expect(qa.page).toHaveURL(/\/products$/)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.goForward()
  await expect(qa.page).toHaveURL(/\/products\?search=mug$/)
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
})

test('C02c repeated search submissions keep a single accurate result set', async ({ qa }) => {
  await qa.goto('/products?search=cotton')
  await expect(qa.page.locator('.shop-results .product-card')).toHaveCount(1)
  const initialSearchRequests = qa.records.filter((record) => (
    record.method === 'GET' && record.path === '/products/discovery'
  )).length

  const search = qa.page.getByRole('combobox', { name: 'Search products and categories' })
  await search.press('Enter')
  await expect(qa.page.locator('.shop-results .product-card')).toHaveCount(1)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  expect(qa.records.filter((record) => (
    record.method === 'GET' && record.path === '/products/discovery'
  ))).toHaveLength(initialSearchRequests)
})

test('C03 product listing supports fixture-backed filters and sorting', async ({ qa }) => {
  await qa.goto('/products')
  await expect(qa.page.getByRole('heading', { name: 'Find your next favourite.' })).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  const minimum = qa.page.getByLabel('Minimum price')
  const maximum = qa.page.getByLabel('Maximum price')
  await minimum.fill('500')
  await maximum.fill('900')
  await qa.page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(qa.page).toHaveURL(/minPrice=500/)
  await expect(qa.page).toHaveURL(/maxPrice=900/)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.expectRequest('GET', '/products/discovery')
})

test('C03a category results show the active category and link to product details', async ({ qa }) => {
  await qa.goto('/products?category=qa-home')
  await expect(qa.page.getByRole('heading', { name: 'QA Home', exact: true })).toBeVisible()
  await expect(qa.page.getByText('1 product', { exact: true })).toBeVisible()
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt')).toHaveCount(0)
  await expect(qa.page.getByRole('radio', { name: 'QA Home' })).toBeChecked()
  await expect(qa.page.locator('.shop-results .product-stock-state')).toHaveText('Out of stock')
  await expect(qa.page.locator('.shop-results .product-image-button img').first()).toHaveJSProperty('naturalWidth', 64)
  await qa.page.getByRole('link', { name: 'View QA Ceramic Mug' }).first().click()
  await expect(qa.page).toHaveURL(/\/product\/qa-ceramic-mug$/)
})

test('C03b category, price, and availability filters combine and persist after refresh', async ({ qa }) => {
  await qa.goto('/products')
  await qa.page.getByRole('radio', { name: 'QA Home' }).check()
  await qa.page.getByLabel('Minimum price').fill('300')
  await qa.page.getByLabel('Maximum price').fill('500')
  await qa.page.getByRole('radio', { name: 'Out of stock' }).check()
  await qa.page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(qa.page).toHaveURL(/category=qa-home/)
  await expect(qa.page).toHaveURL(/minPrice=300/)
  await expect(qa.page).toHaveURL(/maxPrice=500/)
  await expect(qa.page).toHaveURL(/availability=out-of-stock/)
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt')).toHaveCount(0)

  await qa.page.reload()
  await expect(qa.page.getByRole('radio', { name: 'QA Home' })).toBeChecked()
  await expect(qa.page.getByLabel('Minimum price')).toHaveValue('300')
  await expect(qa.page.getByLabel('Maximum price')).toHaveValue('500')
  await expect(qa.page.getByRole('radio', { name: 'Out of stock' })).toBeChecked()
  await qa.page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(qa.page).toHaveURL(/\/products$/)
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.getByRole('radio', { name: 'In stock' }).check()
  await qa.page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(qa.page).toHaveURL(/availability=in-stock/)
  await expect(qa.page.locator('.shop-results .product-title')).toHaveText(['QA Cotton Shirt'])
})

test('C03c available sorting options reorder fixture-backed product cards', async ({ qa }) => {
  await qa.goto('/products')
  const sort = qa.page.locator('.shop-toolbar-actions select')
  const titles = qa.page.locator('.shop-results .product-title')

  await sort.selectOption('price-asc')
  await expect(qa.page).toHaveURL(/sort=price-asc/)
  await expect(titles).toHaveText(['QA Ceramic Mug', 'QA Cotton Shirt'])

  await sort.selectOption('price-desc')
  await expect(qa.page).toHaveURL(/sort=price-desc/)
  await expect(titles).toHaveText(['QA Cotton Shirt', 'QA Ceramic Mug'])

  await sort.selectOption('newest')
  await expect(qa.page).not.toHaveURL(/sort=/)
  await expect(titles).toHaveText(['QA Ceramic Mug', 'QA Cotton Shirt'])

  await sort.selectOption('rating')
  await expect(qa.page).toHaveURL(/sort=rating/)
  await expect(titles).toHaveText(['QA Cotton Shirt', 'QA Ceramic Mug'])

  await sort.selectOption('popular')
  await expect(qa.page).toHaveURL(/sort=popular/)
  await expect(titles).toHaveText(['QA Ceramic Mug', 'QA Cotton Shirt'])
})

test('C03d mobile filter drawer applies availability and restores focus when closed', async ({ qa }) => {
  await qa.page.setViewportSize({ width: 390, height: 844 })
  await qa.goto('/products')
  const trigger = qa.page.getByRole('button', { name: 'Filter & Sort' })
  for (let index = 0; index < 40; index += 1) {
    await qa.page.keyboard.press('Tab')
    if (await trigger.evaluate((element) => element === document.activeElement)) break
  }
  await expect(trigger).toBeFocused()
  await qa.page.keyboard.press('Enter')
  const drawer = qa.page.getByRole('dialog', { name: 'Product filters' })
  await expect(drawer).toBeVisible()
  const closeButton = drawer.getByRole('button', { name: 'Close filters' })
  await expect(closeButton).toBeFocused()
  await expect.poll(() => closeButton.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
  await expect.poll(() => closeButton.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  await qa.page.keyboard.press('Shift+Tab')
  await expect(drawer.getByRole('button', { name: 'Apply filters' })).toBeFocused()
  await qa.page.keyboard.press('Tab')
  await expect(closeButton).toBeFocused()
  await drawer.getByRole('radio', { name: 'Out of stock' }).check()
  await drawer.getByRole('button', { name: 'Apply filters' }).click()
  await expect(drawer).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(qa.page.getByText('QA Ceramic Mug').first()).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt')).toHaveCount(0)
})

test('C03e listing empty and error states are explicit', async ({ qa }) => {
  await qa.goto('/products?search=qa-no-matching-product')
  await expect(qa.page.getByRole('heading', { name: 'No results for “qa-no-matching-product”' })).toBeVisible()
  await qa.page.locator('.shop-page .page-empty').getByRole('button', { name: 'Clear search' }).click()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.goto('/products?category=qa-empty')
  await expect(qa.page.getByRole('heading', { name: 'No products in Qa Empty yet' })).toBeVisible()

  qa.overrideApi('GET', '/products/discovery', {
    status: 503,
    message: 'QA catalogue unavailable.',
    fixture: 'qa-product-discovery-error',
  })
  await qa.goto('/products')
  await expect(qa.page.getByRole('alert').getByRole('heading', { name: 'Products couldn’t be loaded' })).toBeVisible()
  await expect(qa.page.getByText('QA catalogue unavailable.')).toBeVisible()
})

test('C03f listing exposes its loading state until the mocked catalogue responds', async ({ qa }) => {
  qa.overrideApi('GET', '/products/discovery', {
    status: 200,
    delayMs: 500,
    data: discoveryResponse(MOCK_PRODUCTS),
    fixture: 'qa-delayed-product-discovery',
  })
  await qa.goto('/products')
  await expect(qa.page.getByRole('status', { name: 'Loading products' })).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
})

test('C03g listing product card adds an in-stock product to the mocked cart', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/products')
  await qa.page.getByRole('button', { name: 'Add QA Cotton Shirt to cart' }).click()
  await qa.expectRequest('POST', '/cart/items')
  await expect(qa.page.getByRole('status').getByText('QA Cotton Shirt added to cart.')).toBeVisible()
})

test('C03h listing rating filter returns only products meeting the selected threshold', async ({ qa }) => {
  await qa.goto('/products')
  await qa.page.getByRole('radio', { name: '4.5+ stars' }).check()
  await qa.page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(qa.page).toHaveURL(/rating=4.5/)
  await expect(qa.page.locator('.shop-results .product-title')).toHaveText(['QA Cotton Shirt'])
  await expect(qa.page.getByText('1 product', { exact: true })).toBeVisible()
})

test('C03i listing image fallback appears when a product has no image', async ({ qa }) => {
  qa.overrideApi('GET', '/products/discovery', {
    status: 200,
    data: discoveryResponse([{ ...MOCK_PRODUCTS[0], image: null }]),
    fixture: 'qa-product-without-image',
  })
  await qa.goto('/products')
  await expect(qa.page.locator('.shop-results .product-image-placeholder')).toHaveText('IMAGE UNAVAILABLE')
})

test('C03j listing pagination advances and returns across mocked product pages', async ({ qa }) => {
  qa.mockApi.setProducts(Array.from({ length: 13 }, (_, index) => {
    const product = MOCK_PRODUCTS[index % MOCK_PRODUCTS.length]
    return {
      ...product,
      id: `qa-page-product-${index + 1}`,
      slug: `qa-page-product-${index + 1}`,
      name: `QA Page Product ${index + 1}`,
      numericPrice: 100 + index,
      price: `₹${100 + index}`,
      createdAt: new Date(Date.UTC(2026, 0, 13 - index)).toISOString(),
    }
  }))
  await qa.goto('/products')
  await expect(qa.page.locator('.shop-results .product-card')).toHaveCount(12)
  await expect(qa.page.getByText('Page 1 of 2')).toBeVisible()
  await qa.page.getByRole('button', { name: 'Next' }).click()
  await expect(qa.page).toHaveURL(/page=2/)
  await expect(qa.page.locator('.shop-results .product-title')).toHaveText(['QA Page Product 13'])
  await expect(qa.page.getByText('Page 2 of 2')).toBeVisible()
  await qa.page.getByRole('button', { name: 'Previous' }).click()
  await expect(qa.page).not.toHaveURL(/page=/)
  await expect(qa.page.locator('.shop-results .product-card')).toHaveCount(12)
})

test('C04 product details and gallery render the selected mock product', async ({ qa }) => {
  await qa.goto('/product/qa-cotton-shirt')
  await expect(qa.page.getByRole('heading', { name: 'QA Cotton Shirt' })).toBeVisible()
  await expect(qa.page.getByText('Fictional QA catalogue item.').first()).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Add to wishlist' })).toBeVisible()
  await qa.expectRequest('GET', '/products/:id')
  await qa.expectRequest('GET', '/products/:id/related')
})

test('C04a variable product gallery shows only product images until a variant is selected, then resets on variant switches', async ({ qa }) => {
  qa.overrideApi('GET', '/products/qa-variable-shirt', {
    status: 200,
    data: variableProduct(),
  })

  await qa.goto('/product/qa-variable-shirt')
  const mainImage = qa.page.locator('.detail-image > img')
  const thumbnails = qa.page.locator('.detail-thumbnails img')
  await expect(mainImage).toHaveAttribute('src', PRODUCT_IMAGE)
  await expect(thumbnails).toHaveCount(2)
  await expect(thumbnails.nth(0)).toHaveAttribute('src', PRODUCT_IMAGE)
  await expect(thumbnails.nth(1)).toHaveAttribute('src', PRODUCT_DETAIL_IMAGE)

  await qa.page.getByRole('button', { name: 'Red', exact: true }).click()
  await expect(mainImage).toHaveAttribute('src', RED_VARIANT_IMAGE)
  await expect(thumbnails).toHaveCount(2)
  await expect(thumbnails.nth(0)).toHaveAttribute('src', RED_VARIANT_IMAGE)
  await expect(thumbnails.nth(1)).toHaveAttribute('src', RED_VARIANT_DETAIL_IMAGE)
  await expect(qa.page.locator(`.detail-thumbnails img[src="${BLUE_VARIANT_IMAGE}"]`)).toHaveCount(0)
  await expect(qa.page.locator(`.detail-thumbnails img[src="${BLUE_VARIANT_DETAIL_IMAGE}"]`)).toHaveCount(0)
  await qa.page.getByRole('button', { name: 'View image 2 of QA Variable Shirt' }).click()
  await expect(mainImage).toHaveAttribute('src', RED_VARIANT_DETAIL_IMAGE)

  await qa.page.getByRole('button', { name: 'Blue', exact: true }).click()
  await expect(mainImage).toHaveAttribute('src', BLUE_VARIANT_IMAGE)
  await expect(thumbnails).toHaveCount(2)
  await expect(thumbnails.nth(0)).toHaveAttribute('src', BLUE_VARIANT_IMAGE)
  await expect(thumbnails.nth(1)).toHaveAttribute('src', BLUE_VARIANT_DETAIL_IMAGE)
  await expect(qa.page.locator(`.detail-thumbnails img[src="${RED_VARIANT_IMAGE}"]`)).toHaveCount(0)
  await expect(qa.page.locator(`.detail-thumbnails img[src="${RED_VARIANT_DETAIL_IMAGE}"]`)).toHaveCount(0)
  await qa.page.getByRole('button', { name: 'Red', exact: true }).click()
  await expect(mainImage).toHaveAttribute('src', RED_VARIANT_DETAIL_IMAGE)
})

test('C04b variable variant using the shared product image falls back to the product gallery', async ({ qa }) => {
  const product = variableProduct({
    variants: variableProduct().variants.map((variant) => ({
      ...variant,
      image: PRODUCT_IMAGE,
      gallery: [],
    })),
  })
  qa.overrideApi('GET', '/products/qa-variable-shirt', { status: 200, data: product })

  await qa.goto('/product/qa-variable-shirt')
  await qa.page.getByRole('button', { name: 'Red', exact: true }).click()

  const thumbnails = qa.page.locator('.detail-thumbnails img')
  await expect(qa.page.locator('.detail-image > img')).toHaveAttribute('src', PRODUCT_IMAGE)
  await expect(thumbnails).toHaveCount(2)
  await expect(thumbnails.nth(0)).toHaveAttribute('src', PRODUCT_IMAGE)
  await expect(thumbnails.nth(1)).toHaveAttribute('src', PRODUCT_DETAIL_IMAGE)
})

test('C04c simple product gallery continues to use product-level images', async ({ qa }) => {
  qa.overrideApi('GET', '/products/qa-cotton-shirt', {
    status: 200,
    data: {
      id: 'qa-product-001',
      slug: 'qa-cotton-shirt',
      name: 'QA Cotton Shirt',
      description: 'Fictional QA catalogue item.',
      image: PRODUCT_IMAGE,
      gallery: [PRODUCT_DETAIL_IMAGE],
      images: [PRODUCT_IMAGE, PRODUCT_DETAIL_IMAGE],
      numericPrice: 799,
      stock: 8,
      inStock: true,
      productType: 'simple',
    },
  })

  await qa.goto('/product/qa-cotton-shirt')
  const mainImage = qa.page.locator('.detail-image > img')
  const thumbnails = qa.page.locator('.detail-thumbnails img')
  await expect(mainImage).toHaveAttribute('src', PRODUCT_IMAGE)
  await expect(thumbnails).toHaveCount(2)
  await qa.page.getByRole('button', { name: 'View image 2 of QA Cotton Shirt' }).click()
  await expect(mainImage).toHaveAttribute('src', PRODUCT_DETAIL_IMAGE)
  await expect(qa.page.locator('.detail-variation-options')).toHaveCount(0)
})

test('C05 wishlist add/remove interactions stay within mocked account data', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/products')
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.getByRole('button', { name: /remove qa cotton shirt from wishlist/i }).click()
  await qa.expectRequest('DELETE', '/wishlist/:id')
  await expect(qa.page.getByRole('button', { name: /add qa cotton shirt to wishlist/i })).toBeVisible()
})

test('C06 cart quantity and remove controls issue only intercepted mutations', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/cart')
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.getByRole('button', { name: /increase qa cotton shirt quantity/i }).click()
  await qa.expectRequest('PATCH', '/cart/items/:id')
  await qa.page.getByRole('button', { name: /remove/i }).first().click()
  await qa.expectRequest('DELETE', '/cart/items/:id')
})

test('C07 coupon validation displays a local mock discount and invalid-code response', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/checkout')
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.getByLabel(/coupon/i).fill('QA10')
  await qa.page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(qa.page.getByText(/discount of/i)).toBeVisible()
  await qa.expectRequest('POST', '/coupons/validate')
})

test('C08 shipping calculation uses fixture rates and serviceability', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/checkout')
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.getByLabel('Select a saved delivery address').selectOption('qa-address-001')
  await expect(qa.page.getByRole('status')).toContainText('Delivery is available to this PIN code.')
  await qa.expectRequest('GET', '/checkout/options')
  await qa.expectRequest('GET', '/addresses')
  await qa.expectRequest('POST', '/shipping/calculate')
})

test('C09 login form validates locally and handles a mocked authentication failure', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/login', { status: 401, fixture: 'qa-login-rejected', message: 'QA mock credentials rejected.' })
  await qa.goto('/login')
  await qa.page.getByLabel('Email address').fill('qa-customer@example.invalid')
  await qa.page.getByLabel('Password').first().fill('mock-password-123')
  await qa.page.getByRole('button', { name: /sign in/i }).click()
  await expect(qa.page.getByRole('alert')).toContainText(/couldn’t verify/i)
  await qa.expectRequest('POST', '/auth/login')
})

test('C10 registration submits a fictional identity and displays mock success navigation', async ({ qa }) => {
  await qa.goto('/register')
  await qa.page.getByLabel('Full name').fill('QA New Customer')
  await qa.page.getByLabel('Email address').fill('qa-new@example.invalid')
  await qa.page.getByLabel('Password').first().fill('mock-password-123')
  await qa.page.getByRole('button', { name: 'Create account' }).click()
  await expect(qa.page).toHaveURL(/\/account$/)
  await expect(qa.page.getByText('QA New Customer').first()).toBeVisible()
  await qa.expectRequest('POST', '/auth/register')
})

test('C11 password recovery and reset use mocked endpoints only', async ({ qa }) => {
  await qa.goto('/forgot-password')
  await qa.page.getByLabel('Email address').fill('qa-customer@example.invalid')
  await qa.page.getByRole('button', { name: /send reset/i }).click()
  await expect(qa.page.getByRole('status')).toContainText('QA mock reset instructions prepared.')
  await qa.expectRequest('POST', '/auth/forgot-password')

  await qa.goto('/reset-password?token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
  await qa.page.getByLabel('One-time reset code').fill('a'.repeat(64))
  await qa.page.getByLabel('New password', { exact: true }).fill('mock-password-456')
  await qa.page.getByLabel('Confirm new password').fill('mock-password-456')
  await qa.page.getByRole('button', { name: 'Reset password' }).click()
  await expect(qa.page.getByRole('status')).toContainText(/password has been reset/i)
  await qa.expectRequest('POST', '/auth/reset-password')
})

test('C12 account profile, address management, and order history use isolated customer fixtures', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/account')
  await expect(qa.page.getByText('qa-customer@example.invalid').first()).toBeVisible()

  await qa.page.getByRole('button', { name: 'Addresses' }).click()
  await expect(qa.page.getByText('100 Fictional Test Lane')).toBeVisible()
  await qa.expectRequest('GET', '/addresses')

  await qa.page.getByRole('button', { name: 'Orders' }).click()
  await expect(qa.page.getByText('QA-ORDER-001').first()).toBeVisible()
  await qa.expectRequest('GET', '/orders')
})

test('C13 order details and tracking display only synthetic shipment data', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.getByText('QA-ORDER-001').first()).toBeVisible()
  await expect(qa.page.getByText('QA-TRACK-001')).toBeVisible()
  await qa.expectRequest('GET', '/orders/:id')
  await qa.expectRequest('GET', '/orders/:id/tracking')
})

test('C14 checkout submits only a mocked order and shows its confirmation', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: true,
      codAvailable: true,
      shippingMethods: ['standard'],
      courierMethods: ['shiprocket'],
      shippingFees: { standard: 50, express: null },
      codFee: 0,
    },
  })
  qa.overrideApi('POST', '/shipping/calculate', {
    status: 200,
    data: {
      subtotal: 1598,
      discount: 0,
      shipping: 50,
      codFee: 0,
      total: 1648,
      codEligibility: { eligible: true, reason: null },
      courierOptions: [{ method: 'shiprocket', serviceable: true, supportsCod: true }],
      serviceability: { configured: true, serviceable: true },
    },
  })
  await qa.goto('/checkout')
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.page.getByLabel('Select a saved delivery address').selectOption('qa-address-001')
  const codPayment = qa.page.getByRole('radio', { name: /^Cash on delivery/i })
  await codPayment.click()
  const dialog = qa.page.getByRole('dialog', { name: 'Prefer a More Convenient Checkout?' })
  await dialog.getByRole('button', { name: 'Continue with Cash on Delivery' }).click()
  await expect(codPayment).toBeChecked()
  await qa.page.getByRole('button', { name: /place cod order/i }).click()
  await qa.expectRequest('POST', '/orders')
  await expect.poll(() => qa.records.find((record) => record.method === 'POST' && record.path === '/orders')?.fixture)
    .toBe('customer-order-create-cod')
  await expect(qa.page.getByRole('heading', { name: /order.*confirmed|thank you/i })).toBeVisible()
})

for (const outcome of ['success', 'failure', 'cancelled', 'pending']) {
  test(`C15 payment ${outcome} state is an intercepted mock, not a transaction`, async ({ qa }) => {
    await qa.seedIdentity('customer')
    await qa.goto('/checkout')
    await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
    await qa.page.getByLabel('Select a saved delivery address').selectOption('qa-address-001')
    const online = qa.page.getByLabel(/online/i)
    if (await online.count()) await online.check()
    await qa.page.getByRole('button', { name: /^(pay now|place cod order)/i }).click()
    await expect(qa.page.getByRole('region', { name: 'Online payment' })).toBeVisible()
    const action = outcome === 'success'
      ? qa.page.getByRole('button', { name: 'Continue payment verification' })
      : outcome === 'failure'
        ? qa.page.getByRole('button', { name: 'Simulate payment failure' })
        : outcome === 'cancelled'
          ? qa.page.getByRole('button', { name: 'Cancel payment' })
          : qa.page.getByRole('button', { name: 'Test invalid response' })
    await action.click()
    await qa.expectRequest('POST', '/orders')
    await qa.expectRequest('POST', '/orders/:id/payment/mock-result')
    if (outcome === 'success') {
      await expect(qa.page.getByRole('heading', { name: /order.*confirmed|thank you/i })).toBeVisible()
    } else {
      await expect(qa.page.getByText(/payment was not completed|payment could not be completed|invalid/i).first()).toBeVisible()
    }
  })
}

test('C16 information pages and footer links render fictional support content', async ({ qa }) => {
  await qa.goto('/about')
  await expect(qa.page.getByRole('heading', { name: 'About QA Store' })).toBeVisible()
  await qa.goto('/faqs')
  await expect(qa.page.getByText('Is this real data?')).toBeVisible()
  await qa.goto('/')
  await expect(qa.page.getByRole('navigation', { name: 'QA Links' })).toBeVisible()
  await qa.expectRequest('GET', '/site-content')
})

test('C17 unknown API requests are blocked and recorded without proxy fallback', async ({ qa }) => {
  await qa.goto('/')
  await qa.page.evaluate(() => fetch('/api/qa-not-declared').catch(() => null))
  await expect.poll(() => qa.unexpected.length).toBe(1)
  expect(qa.unexpected[0]).toMatchObject({
    method: 'GET',
    path: '/api/:id',
    result: 'blocked-unmocked-api',
  })
  qa.acknowledgeBlocked('GET', '/api/:id')
})

test('C18 external network requests are aborted and recorded', async ({ qa }) => {
  await qa.goto('/')
  const result = await qa.page.evaluate(async () => {
    try {
      await fetch('https://example.invalid/qa-network-guard')
      return 'unexpected-response'
    } catch {
      return 'blocked'
    }
  })
  expect(result).toBe('blocked')
  expect(qa.unexpected).toContainEqual({
    method: 'GET',
    path: '[external]',
    fixture: null,
    status: null,
    result: 'blocked-external',
  })
  qa.acknowledgeBlocked('GET', '[external]')
})

test('C19 cart drawer traps keyboard focus and closes with Escape', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/')
  const cartTrigger = qa.page.getByRole('button', { name: /^Cart,/ })
  await cartTrigger.click()

  const dialog = qa.page.getByRole('dialog', { name: /your bag/i })
  await expect(dialog).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Close bag' })).toBeFocused()
  await qa.page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Checkout' })).toBeFocused()
  await qa.page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(cartTrigger).toBeFocused()
})

test('C20 product policy dialog traps keyboard focus and closes with Escape', async ({ qa }) => {
  await qa.goto('/product/qa-cotton-shirt')
  const policyTrigger = qa.page.getByRole('button', { name: /free delivery/i })
  await expect(policyTrigger).toBeVisible()
  await policyTrigger.click()

  const dialog = qa.page.getByRole('dialog', { name: 'Free delivery' })
  await expect(dialog).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Close policy details' })).toBeFocused()
  await qa.page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(policyTrigger).toBeFocused()
})
