import { test, expect } from '../support/isolated-test.js'
import { MOCK_PRODUCTS } from '../fixtures/mock-data.js'

test('W01 populated Wishlist shows the saved count and removes an item persistently', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/wishlist')

  await expect(qa.page.getByRole('heading', { name: 'Your wishlist.' })).toBeVisible()
  await expect(qa.page.getByText('1 saved item', { exact: true })).toBeVisible()
  await expect(qa.page.getByRole('img', { name: 'QA Cotton Shirt' })).toBeVisible()
  await qa.expectRequest('GET', '/wishlist')

  await qa.page.getByRole('button', { name: 'Remove QA Cotton Shirt from wishlist' }).click()
  await qa.expectRequest('DELETE', '/wishlist/:id')
  await expect(qa.page.getByRole('heading', { name: 'Nothing saved just yet.' })).toBeVisible()

  await qa.page.reload()
  await expect(qa.page.getByRole('heading', { name: 'Nothing saved just yet.' })).toBeVisible()
  await qa.expectRequest('GET', '/wishlist')
})

test('W02 Wishlist Add to Cart uses the mock cart action and confirms success', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/wishlist')

  await qa.page.getByRole('button', { name: 'Add QA Cotton Shirt to cart' }).click()
  await expect(qa.page.getByRole('button', { name: 'QA Cotton Shirt added to cart' })).toBeVisible()
  await qa.expectRequest('POST', '/cart/items')
})

test('W03 Wishlist Buy Now adds the item before navigating to checkout', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/wishlist')

  await qa.page.getByRole('button', { name: 'Buy Now' }).click()
  await expect(qa.page).toHaveURL(/\/checkout$/)
  await qa.expectRequest('POST', '/cart/items')
})

test('W04 empty Wishlist offers a working Continue Shopping action', async ({ qa }) => {
  qa.overrideApi('GET', '/wishlist', {
    status: 200,
    fixture: 'qa-empty-wishlist',
    data: [],
  })
  await qa.seedIdentity('customer')
  await qa.goto('/wishlist')

  await expect(qa.page.getByRole('heading', { name: 'Nothing saved just yet.' })).toBeVisible()
  await expect(qa.page.getByRole('link', { name: 'Explore products' })).toBeVisible()
  await qa.page.getByRole('link', { name: 'Explore products' }).click()
  await expect(qa.page).toHaveURL(/\/products$/)
  await qa.expectRequest('GET', '/wishlist')
})

test('W05 Wishlist displays loading state while the catalogue request is pending', async ({ qa }) => {
  qa.overrideApi('GET', '/products', {
    status: 200,
    fixture: 'qa-delayed-wishlist-catalogue',
    data: [],
    delayMs: 400,
  })
  await qa.seedIdentity('customer')
  await qa.goto('/wishlist')

  await expect(qa.page.getByRole('status', { name: 'Loading your saved finds' })).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
})

test('W06 Wishlist reports catalogue errors and offers retry', async ({ qa }) => {
  qa.overrideApi('GET', '/products', {
    status: 503,
    fixture: 'qa-wishlist-catalogue-error',
    message: 'QA catalogue temporarily unavailable.',
  })
  await qa.seedIdentity('customer')
  await qa.goto('/wishlist')

  await expect(qa.page.getByRole('heading', { name: 'Your saved finds couldn’t be loaded.' })).toBeVisible()
  await expect(qa.page.getByRole('alert').getByText('QA catalogue temporarily unavailable.')).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await qa.expectRequest('GET', '/products')
})

test('W07 guest wishlist additions persist across navigation and reload', async ({ qa }) => {
  await qa.goto('/products')
  const mugCard = qa.page.locator('.product-card').filter({ hasText: 'QA Ceramic Mug' })
  await mugCard.getByRole('button', { name: 'Add QA Ceramic Mug to wishlist' }).click()
  await expect(mugCard.getByRole('button', { name: 'Remove QA Ceramic Mug from wishlist' })).toHaveAttribute('aria-pressed', 'true')

  await qa.page.locator('.wishlist-action').click()
  await expect(qa.page.getByRole('heading', { name: 'Your wishlist.' })).toBeVisible()
  await expect(qa.page.getByText('1 saved item', { exact: true })).toBeVisible()
  await expect(qa.page.getByRole('img', { name: 'QA Ceramic Mug' })).toBeVisible()

  await qa.page.reload()
  await expect(qa.page.getByRole('img', { name: 'QA Ceramic Mug' })).toBeVisible()
  const savedIds = await qa.page.evaluate(() => JSON.parse(localStorage.getItem('uvsprime_wishlist') || '[]'))
  expect(savedIds).toEqual(['qa-product-002'])
})

test('W08 authenticated wishlist state stays consistent between listing, details, and Wishlist', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/products')
  const mugCard = qa.page.locator('.product-card').filter({ hasText: 'QA Ceramic Mug' })
  await mugCard.getByRole('button', { name: 'Add QA Ceramic Mug to wishlist' }).click()
  await qa.expectRequest('POST', '/wishlist/:id')
  await expect(mugCard.getByRole('button', { name: 'Remove QA Ceramic Mug from wishlist' })).toHaveAttribute('aria-pressed', 'true')

  await mugCard.locator('.product-card-link').click()
  await expect(qa.page.getByRole('heading', { name: 'QA Ceramic Mug' })).toBeVisible()
  const detailWishlist = qa.page.getByRole('button', { name: 'Remove from wishlist' })
  await expect(detailWishlist).toHaveAttribute('aria-pressed', 'true')
  await detailWishlist.click()
  await qa.expectRequest('DELETE', '/wishlist/:id')
  await expect(qa.page.getByRole('button', { name: 'Add to wishlist' })).toHaveAttribute('aria-pressed', 'false')

  await qa.page.locator('.wishlist-action').click()
  await expect(qa.page.getByRole('heading', { name: 'Your wishlist.' })).toBeVisible()
  await expect(qa.page.getByText('1 saved item', { exact: true })).toBeVisible()
  await expect(qa.page.getByRole('img', { name: 'QA Cotton Shirt' })).toBeVisible()
  await expect(qa.page.getByRole('img', { name: 'QA Ceramic Mug' })).toHaveCount(0)
})

test('W09 rapid wishlist toggles do not duplicate saved products', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/products')
  const mugCard = qa.page.locator('.product-card').filter({ hasText: 'QA Ceramic Mug' })
  const addButton = mugCard.getByRole('button', { name: 'Add QA Ceramic Mug to wishlist' })
  await addButton.evaluate((button) => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await expect(mugCard.getByRole('button', { name: 'Remove QA Ceramic Mug from wishlist' })).toHaveAttribute('aria-pressed', 'true')
  await qa.expectRequest('POST', '/wishlist/:id')
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/wishlist/:id')).toHaveLength(1)

  await qa.page.locator('.wishlist-action').click()
  await expect(qa.page.getByText('2 saved items', { exact: true })).toBeVisible()
  await expect(qa.page.getByRole('img', { name: 'QA Cotton Shirt' })).toBeVisible()
  await expect(qa.page.getByRole('img', { name: 'QA Ceramic Mug' })).toBeVisible()
})

test('W10 failed wishlist mutation reports the error and restores the saved state', async ({ qa }) => {
  qa.overrideApi('POST', '/wishlist/qa-product-002', {
    status: 503,
    fixture: 'qa-wishlist-add-error',
    message: 'QA wishlist temporarily unavailable.',
  })
  await qa.seedIdentity('customer')
  await qa.goto('/products')
  const mugCard = qa.page.locator('.product-card').filter({ hasText: 'QA Ceramic Mug' })
  await mugCard.getByRole('button', { name: 'Add QA Ceramic Mug to wishlist' }).click()
  await expect(mugCard.locator('.product-tools .product-action-status')).toContainText('could not be updated in your wishlist')
  await expect(mugCard.getByRole('button', { name: 'Add QA Ceramic Mug to wishlist' })).toHaveAttribute('aria-pressed', 'false')
  await qa.expectRequest('GET', '/wishlist')
})

test('W11 long wishlist product names and missing images remain usable on mobile', async ({ qa }) => {
  const longName = `QA ${'Ceramic Mug '.repeat(7).trim()}`
  qa.mockApi.setProducts([
    ...MOCK_PRODUCTS,
    {
      ...MOCK_PRODUCTS[1],
      id: 'qa-product-long-title',
      slug: 'qa-product-long-title',
      name: longName,
      image: null,
      images: [],
    },
  ])
  await qa.seedIdentity('customer')
  await qa.page.setViewportSize({ width: 320, height: 900 })
  await qa.goto('/products')

  const productCard = qa.page.locator('.product-card').filter({ hasText: longName })
  await productCard.getByRole('button', { name: `Add ${longName} to wishlist` }).click()
  await qa.expectRequest('POST', '/wishlist/:id')
  await expect(productCard.getByRole('button', { name: `Remove ${longName} from wishlist` })).toHaveAttribute('aria-pressed', 'true')

  await qa.page.locator('.wishlist-action').click()
  const savedCard = qa.page.locator('.wishlist-page .product-card').filter({ hasText: longName })
  await expect(savedCard.locator('.product-title')).toHaveText(longName)
  await expect(savedCard.locator('.product-image-placeholder')).toBeVisible()
  const widths = await savedCard.evaluate((card) => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
    right: card.getBoundingClientRect().right,
    titleScrollWidth: card.querySelector('.product-title').scrollWidth,
    titleClientWidth: card.querySelector('.product-title').clientWidth,
  }))
  expect(widths.document, JSON.stringify(widths)).toBeLessThanOrEqual(widths.viewport)
  expect(widths.right, JSON.stringify(widths)).toBeLessThanOrEqual(widths.viewport)
  expect(widths.titleScrollWidth, JSON.stringify(widths)).toBeLessThanOrEqual(widths.titleClientWidth)
})
