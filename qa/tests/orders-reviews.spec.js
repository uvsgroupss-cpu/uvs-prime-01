import { test, expect } from '../support/isolated-test.js'
import { MOCK_ORDER, MOCK_REVIEWS, MOCK_TRACKING } from '../fixtures/mock-data.js'

const ORDER_PATH = '/orders/qa-order-001'
const REVIEW_PATH = '/products/qa-cotton-shirt/reviews'

async function openReviews(page) {
  await page.getByRole('tab', { name: 'Reviews' }).click()
  await expect(page.getByRole('heading', { name: 'Reviews', exact: true })).toBeVisible()
}

async function fillReview(page, comment = 'Fictional feedback for isolated QA.') {
  await page.getByLabel('Review comment').fill(comment)
}

test('OR01 order details show multiple items, prices, address, and totals', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setOrder({
    ...structuredClone(MOCK_ORDER),
    items: [
      ...structuredClone(MOCK_ORDER.items),
      {
        id: 'qa-order-item-002',
        productId: 'qa-product-002',
        productName: 'QA Ceramic Mug',
        unitPrice: 399,
        quantity: 1,
        lineTotal: 399,
        image: MOCK_ORDER.items[0].image,
        variantAttributes: { Finish: 'Matte' },
      },
    ],
    subtotal: 1997,
    total: 2047,
  })

  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.locator('.success-order-heading strong')).toHaveText('QA-ORDER-001')
  await expect(qa.page.getByRole('heading', { name: 'Items (3)' })).toBeVisible()
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await expect(qa.page.getByText('QA Ceramic Mug')).toBeVisible()
  await expect(qa.page.getByText('Matte')).toBeVisible()
  await expect(qa.page.getByText('100 Fictional Test Lane')).toBeVisible()
  await expect(qa.page.getByText('₹1,997')).toBeVisible()
  await expect(qa.page.getByText('₹2,047')).toBeVisible()
  await qa.expectRequest('GET', '/orders/:id')
})

test('OR02 an order item with no image has an accessible visible fallback', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setOrder({
    ...structuredClone(MOCK_ORDER),
    items: [
      ...structuredClone(MOCK_ORDER.items),
      {
        id: 'qa-order-item-no-image',
        productId: 'qa-product-no-image',
        productName: 'QA Product Without an Image',
        unitPrice: 250,
        quantity: 1,
        lineTotal: 250,
        image: null,
      },
    ],
  })

  await qa.goto('/account/orders/qa-order-001')
  const missingImageItem = qa.page.locator('.success-order-item').filter({ hasText: 'QA Product Without an Image' })
  await expect(missingImageItem).toBeVisible()
  await expect(missingImageItem.locator('.product-image-placeholder')).toHaveText('NO IMAGE')
  await expect(missingImageItem.locator('img')).toHaveCount(0)
  const validImage = qa.page.locator('.success-order-item img')
  await expect(validImage).toHaveAttribute('src', /^data:image/)
  expect(qa.consoleErrors.some((message) => message.includes('An empty string ("") was passed to the src attribute'))).toBe(false)
})

test('OR03 invalid and unknown order IDs show the not-found state', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/account/orders/%25')
  await expect(qa.page.getByRole('heading', { name: 'Order not found.' })).toBeVisible()

  await qa.goto('/account/orders/qa-order-not-found')
  await expect(qa.page.getByRole('heading', { name: 'Order not found.' })).toBeVisible()
  await expect(qa.page.getByText('This order could not be found in your account.')).toBeVisible()
  expect(qa.records.filter((record) => record.method === 'GET' && record.path === '/orders/:id')).toHaveLength(2)
})

test('OR04 order loading, API error, and retry use deterministic mock responses', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', ORDER_PATH, {
    status: 200,
    data: structuredClone(MOCK_ORDER),
    delayMs: 250,
  })
  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.getByRole('status')).toContainText('Loading order details…')
  await expect(qa.page.locator('.success-order-heading strong')).toHaveText('QA-ORDER-001')

  qa.overrideApiSequence('GET', ORDER_PATH, [
    { status: 503, message: 'QA order service is temporarily unavailable.' },
    { status: 503, message: 'QA order service is temporarily unavailable.' },
    { status: 200, data: structuredClone(MOCK_ORDER) },
  ])
  await qa.page.reload()
  await expect(qa.page.getByRole('heading', { name: 'Order details could not be loaded.' })).toBeVisible()
  await expect(qa.page.getByText('QA order service is temporarily unavailable.')).toBeVisible()
  await qa.page.getByRole('button', { name: 'Try again' }).click()
  await expect(qa.page.locator('.success-order-heading strong')).toHaveText('QA-ORDER-001')
})

for (const status of ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']) {
  test(`OR05 order status ${status} renders status and supported progress state`, async ({ qa }) => {
    await qa.seedIdentity('customer')
    qa.mockApi.setOrder({ ...structuredClone(MOCK_ORDER), status })
    qa.mockApi.setTracking({})
    await qa.goto('/account/orders/qa-order-001')
    await expect(qa.page.locator('.success-order-heading .order-status')).toHaveText(status)
    if (['pending', 'confirmed', 'processing', 'shipped', 'delivered'].includes(status)) {
      const progressLabel = ['pending', 'confirmed'].includes(status)
        ? 'Ordered'
        : status.charAt(0).toUpperCase() + status.slice(1)
      await expect(qa.page.getByRole('list', { name: `Order progress: ${progressLabel}` })).toBeVisible()
    } else {
      await expect(qa.page.locator('.order-cancelled-state')).toContainText('This order was cancelled.')
    }
  })
}

test('OR05 unsupported order status failed remains visible in the order summary', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setOrder({ ...structuredClone(MOCK_ORDER), status: 'failed' })
  qa.mockApi.setTracking({})
  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.locator('.success-order-heading .order-status')).toHaveText('failed')
})

test('OR06 an unavailable order ID cannot reveal another mocked customer order', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/account/orders/qa-other-customer-order')
  await expect(qa.page.getByRole('heading', { name: 'Order not found.' })).toBeVisible()
  await expect(qa.page.getByText('QA-ORDER-001')).toHaveCount(0)
})

test('TR01 tracking shows supplied shipment status, reference, events, and timestamps', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setTracking({
    ...structuredClone(MOCK_TRACKING),
    status: 'in_transit',
    courier: 'QA Mock Carrier',
    awbCode: 'QA-TRACK-001',
    events: [
      { status: 'picked_up', description: 'Mock pickup.', occurredAt: '2026-01-05T00:00:00.000Z' },
      { status: 'in_transit', description: 'Mock transit.', location: 'Mock City', occurredAt: '2026-01-06T00:00:00.000Z' },
    ],
  })
  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.getByText('in_transit', { exact: true })).toBeVisible()
  await expect(qa.page.getByText('Courier · QA Mock Carrier')).toBeVisible()
  await expect(qa.page.getByText('Tracking reference · QA-TRACK-001')).toBeVisible()
  const stepper = qa.page.getByRole('list', { name: 'Order progress: Shipped' })
  await expect(stepper.locator('li strong')).toHaveText([
    'Ordered',
    'Processing',
    'Shipped',
    'Out for delivery',
    'Delivered',
  ])
  await expect(stepper.locator('time')).toHaveCount(2)
  await expect(stepper.locator('time').nth(0)).toHaveAttribute('datetime', '2026-01-04T00:00:00.000Z')
  await expect(stepper.locator('time').nth(1)).toHaveAttribute('datetime', '2026-01-05T00:00:00.000Z')
  const timeline = qa.page.getByRole('list', { name: 'Shipment tracking timeline' })
  await expect(timeline.getByText('picked up')).toBeVisible()
  await expect(timeline.getByText(/Mock City ·/)).toBeVisible()
  await expect(timeline.locator('time')).toHaveCount(2)
})

test('TR02 missing tracking details are reported without inventing shipment updates', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setTracking({})
  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.getByRole('status')).toContainText('Tracking not available yet.')
  await expect(qa.page.getByRole('region', { name: 'Order next steps' })).toContainText(
    'Follow each milestone below as your order is packed, dispatched, and delivered.',
  )
  await expect(qa.page.getByRole('list', { name: 'Shipment tracking timeline' })).toHaveCount(0)
})

test('TR03 tracking loading, failure, and retry are visible', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApiSequence('GET', `${ORDER_PATH}/tracking`, [
    { status: 503, message: 'QA tracking service is unavailable.', delayMs: 250 },
    { status: 200, data: structuredClone(MOCK_TRACKING) },
  ])
  await qa.goto('/account/orders/qa-order-001')
  await expect(qa.page.locator('.order-shipment-section .tracking-loading')).toHaveText('Loading tracking information…')
  await expect(qa.page.getByRole('alert')).toContainText('QA tracking service is unavailable.')
  await qa.page.getByRole('button', { name: 'Retry tracking' }).click()
  await expect(qa.page.getByText('QA-TRACK-001')).toBeVisible()
})

for (const status of ['created', 'in_transit', 'delivered', 'failed', 'cancelled']) {
  test(`TR04 shipment status ${status} is rendered as supplied by the mock`, async ({ qa }) => {
    await qa.seedIdentity('customer')
    qa.mockApi.setTracking({ ...structuredClone(MOCK_TRACKING), status, events: [] })
    await qa.goto('/account/orders/qa-order-001')
    await expect(qa.page.locator('.shipment-status-summary')).toHaveAttribute('data-status', status)
    await expect(qa.page.locator('.shipment-status-summary > strong')).toHaveText(status)
  })
}

test('RV01 populated product reviews display ratings, reviewer, title, and text', async ({ qa }) => {
  qa.mockApi.setReviews('qa-cotton-shirt', [
    ...structuredClone(MOCK_REVIEWS),
    {
      id: 'qa-review-002',
      customerName: 'QA Second Reviewer',
      rating: 4,
      title: 'Another fictional review',
      body: 'A second mock review for pagination and layout checks.',
      createdAt: '2026-01-03T00:00:00.000Z',
    },
  ])
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await expect(qa.page.getByText('QA Customer', { exact: true })).toBeVisible()
  await expect(qa.page.getByText('Fictional QA review')).toBeVisible()
  await expect(qa.page.getByText('Mock review content for isolated frontend testing.')).toBeVisible()
  await expect(qa.page.getByText('QA Second Reviewer')).toBeVisible()
  await expect(qa.page.getByLabel('4 out of 5 stars')).toBeVisible()
})

test('RV02 an empty review list displays the existing empty state', async ({ qa }) => {
  qa.mockApi.setReviews('qa-cotton-shirt', [])
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await expect(qa.page.getByText('There are no published reviews for this product yet.')).toBeVisible()
})

test('RV03 review rating selection supports keyboard and validates missing rating/comment', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await fillReview(qa.page)
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Choose a star rating to continue.')

  const fiveStars = qa.page.getByRole('button', { name: '5 stars' })
  await fiveStars.focus()
  await qa.page.keyboard.press('Enter')
  await expect(fiveStars).toHaveAttribute('aria-pressed', 'true')
  await expect(qa.page.locator('.detail-review-rating-label')).toContainText('5 out of 5')

  await qa.page.getByRole('button', { name: '3 stars' }).click()
  await qa.page.getByLabel('Review comment').fill('')
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect.poll(() => qa.page.getByLabel('Review comment').evaluate((textarea) => textarea.validity.valueMissing)).toBe(true)
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/products/:id/reviews')).toBe(false)
})

test('RV04 a valid review can be submitted through the isolated mock', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await qa.page.getByRole('button', { name: '4 stars' }).click()
  await fillReview(qa.page, 'A successful fictional review.')
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.locator('.detail-review-feedback')).toContainText('awaiting moderation')
  await qa.expectRequest('POST', '/products/:id/reviews')
})

test('RV05 mocked review validation failure is explicit and permits correction', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setReviewPostResponse('qa-cotton-shirt', {
    status: 422,
    message: 'QA mock review validation failed.',
  })
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await qa.page.getByRole('button', { name: '4 stars' }).click()
  await fillReview(qa.page)
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('QA mock review validation failed.')
  await qa.page.getByLabel('Review comment').fill('Corrected fictional review.')
  qa.mockApi.setReviewPostResponse('qa-cotton-shirt', { status: 201 })
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.locator('.detail-review-feedback')).toContainText('awaiting moderation')
})

test('RV06 server failure can be retried after a transient mock error', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setReviewPostResponse('qa-cotton-shirt', {
    status: 500,
    message: 'QA mock review server failure.',
  })
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await qa.page.getByRole('button', { name: '5 stars' }).click()
  await fillReview(qa.page)
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('QA mock review server failure.')

  qa.mockApi.setReviewPostResponse('qa-cotton-shirt', { status: 201 })
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.locator('.detail-review-feedback')).toContainText('awaiting moderation')
  await expect.poll(() => qa.records.filter((record) => (
    record.method === 'POST' && record.path === '/products/:id/reviews'
  ))).toHaveLength(2)
})

test('RV07 duplicate review submission is blocked while the mocked request is pending', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setReviewPostResponse('qa-cotton-shirt', { status: 201, delayMs: 300 })
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await qa.page.getByRole('button', { name: '5 stars' }).click()
  await fillReview(qa.page)
  await qa.page.getByRole('button', { name: 'Submit review' }).click()
  await expect(qa.page.getByRole('button', { name: 'Submitting…' })).toBeDisabled()
  await qa.expectRequest('POST', '/products/:id/reviews')
  await expect(qa.page.locator('.detail-review-feedback')).toContainText('awaiting moderation')
  expect(qa.records.filter((record) => (
    record.method === 'POST' && record.path === '/products/:id/reviews'
  ))).toHaveLength(1)
})

test('RV08 review loading, error, and retry use deterministic mock responses', async ({ qa }) => {
  qa.overrideApiSequence('GET', REVIEW_PATH, [
    { status: 503, message: 'QA reviews are temporarily unavailable.' },
    { status: 503, message: 'QA reviews are temporarily unavailable.' },
    {
      status: 200,
      data: structuredClone(MOCK_REVIEWS),
      meta: { page: 1, limit: 5, total: 1, pages: 1 },
      delayMs: 250,
    },
  ])
  await qa.goto('/product/qa-cotton-shirt')
  await openReviews(qa.page)
  await expect(qa.page.getByRole('alert')).toContainText('QA reviews are temporarily unavailable.')
  await qa.page.getByRole('button', { name: 'Try again' }).click()
  await expect(qa.page.locator('.detail-reviews [role="status"]')).toContainText('Loading reviews…')
  await expect(qa.page.getByText('Fictional QA review')).toBeVisible()
})

for (const width of [320, 390, 430, 768, 1024, 1440]) {
  test(`OR-RV-R${width} order details and product reviews fit the viewport`, async ({ qa }, testInfo) => {
    await qa.seedIdentity('customer')
    await qa.page.setViewportSize({ width, height: 900 })
    qa.mockApi.setOrder({
      ...structuredClone(MOCK_ORDER),
      items: [
        ...structuredClone(MOCK_ORDER.items),
        {
          id: 'qa-order-item-long',
          productId: 'qa-product-long',
          productName: 'QA Fictional Product With a Long Name for Responsive Wrapping',
          unitPrice: 399,
          quantity: 1,
          lineTotal: 399,
          image: MOCK_ORDER.items[0].image,
        },
      ],
    })
    qa.mockApi.setTracking(structuredClone(MOCK_TRACKING))
    await qa.goto('/account/orders/qa-order-001')
    await expect(qa.page.locator('.success-order-heading strong')).toHaveText('QA-ORDER-001')
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await qa.page.screenshot({ path: testInfo.outputPath('order-details.png'), fullPage: true })

    await qa.goto('/product/qa-cotton-shirt')
    await openReviews(qa.page)
    await expect(qa.page.getByRole('button', { name: 'Submit review' })).toBeVisible()
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    const starTargets = await qa.page.locator('.detail-review-stars button').evaluateAll((buttons) => buttons.map((button) => {
      const { width: targetWidth, height: targetHeight } = button.getBoundingClientRect()
      return { label: button.getAttribute('aria-label'), width: targetWidth, height: targetHeight }
    }))
    expect(starTargets).toHaveLength(5)
    await qa.page.screenshot({ path: testInfo.outputPath('product-reviews.png'), fullPage: true })
    expect(qa.unexpected).toEqual([])
    expect(qa.pageErrors).toEqual([])
  })
}
