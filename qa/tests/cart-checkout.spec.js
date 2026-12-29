import { test, expect } from '../support/isolated-test.js'
import { MOCK_ADDRESS, MOCK_CART, MOCK_ORDER } from '../fixtures/mock-data.js'

function cartItem(overrides = {}) {
  return {
    ...structuredClone(MOCK_CART.items[0]),
    ...overrides,
  }
}

function totalFor(page) {
  return page.locator('.checkout-summary .summary-total strong').nth(1)
}

test('COD checkout confirms a high-value local test order', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem({ price: 4499, numericPrice: 4499, quantity: 1 })])
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: true, codAvailable: true, codSimulation: true,
      shippingMethods: ['standard'], courierMethods: ['shiprocket'],
      shippingFees: { standard: 50, express: null },
    },
  })
  qa.overrideApi('POST', '/shipping/calculate', {
    status: 200,
    data: {
      subtotal: 4499, discount: 0, shipping: 50, codFee: 0, total: 4549,
      codEligibility: { eligible: true, reason: null },
      courierOptions: [{ method: 'shiprocket', serviceable: true, supportsCod: true }],
      serviceability: { configured: true, serviceable: true },
    },
  })
  await qa.goto('/checkout')
  const cod = qa.page.getByRole('radio', { name: /^Cash on delivery/i })
  await expect(cod).toBeEnabled()
  await expect(qa.page.getByText('Local test only · no real delivery or collection')).toBeVisible()
  await cod.click()
  await qa.page.getByRole('button', { name: 'Continue with Cash on Delivery' }).click()
  await expect(cod).toBeChecked()
  const orderRequest = qa.page.waitForRequest((request) =>
    request.method() === 'POST' && new URL(request.url()).pathname === '/api/orders')
  await qa.page.getByRole('button', { name: /Place COD order/i }).click()
  expect((await orderRequest).postDataJSON().paymentMethod).toBe('cod')
  await expect(qa.page.getByRole('heading', { name: /order.*confirmed|thank you/i })).toBeVisible()
  expect(qa.unexpected).toEqual([])
})

function variableProduct() {
  const image = MOCK_CART.items[0].image
  return {
    id: 'qa-variable-shirt',
    slug: 'qa-variable-shirt',
    name: 'QA Variable Shirt',
    description: 'Fictional variable QA product.',
    image,
    images: [image],
    numericPrice: 799,
    stock: 8,
    inStock: true,
    productType: 'variable',
    variationAttributes: [{ name: 'Color', values: ['Red', 'Blue'], variation: true }],
    variants: [
      { id: 'qa-red-variant', attributes: { Color: 'Red' }, price: 799, stock: 4, image, isActive: true },
      { id: 'qa-blue-variant', attributes: { Color: 'Blue' }, price: 899, stock: 3, image, isActive: true },
    ],
  }
}

test('CC01 cart quantity, subtotal, remove, and reload preserve the mocked cart state', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem()])
  await qa.goto('/cart')

  const line = qa.page.locator('.cart-page-item')
  await expect(line).toContainText('QA Cotton Shirt')
  await expect(line.locator('.cart-item-variant')).toHaveCount(0)
  await expect(line.locator('.cart-page-item-total')).toContainText('1,598')
  await qa.page.getByRole('button', { name: 'Increase QA Cotton Shirt quantity' }).click()
  await expect(line.locator('.cart-page-item-total')).toContainText('2,397')
  await expect(qa.page.getByText('3 items', { exact: true }).first()).toBeVisible()

  await qa.page.reload()
  await expect(qa.page.locator('.cart-page-item .quantity-control span')).toHaveText('3')
  await expect(qa.page.locator('.cart-page-item-total')).toContainText('2,397')
  await qa.page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(qa.page.getByRole('heading', { name: 'Your bag is taking a little break.' })).toBeVisible()
  await expect(qa.page.locator('.cart-page--empty .page-empty a.button-primary')).toHaveText('Explore the collection')
  expect(qa.unexpected).toEqual([])
})

test('CC01a cart drawer shows an aligned accessible trash icon beside quantity', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem()])
  await qa.goto('/')
  await qa.page.getByRole('button', { name: /^Cart,/ }).click()

  const dialog = qa.page.getByRole('dialog', { name: /your bag/i })
  const controls = dialog.locator('.cart-item-controls')
  const quantity = controls.locator('.quantity-control')
  const remove = controls.getByRole('button', { name: 'Remove QA Cotton Shirt from bag' })
  await expect(remove.locator('svg')).toHaveCount(1)

  const [quantityBox, removeBox] = await Promise.all([quantity.boundingBox(), remove.boundingBox()])
  expect(removeBox.x).toBeGreaterThan(quantityBox.x)
  expect(Math.abs((removeBox.y + removeBox.height / 2) - (quantityBox.y + quantityBox.height / 2))).toBeLessThan(1)

  await remove.click()
  await expect(dialog.getByText('Your bag is taking a little break.')).toBeVisible()
  expect(qa.unexpected).toEqual([])
})

test('CC02 cart minimum quantity and mocked stock-limit errors retain the current item', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem({ quantity: 1 })])
  await qa.goto('/cart')

  const decrease = qa.page.getByRole('button', { name: 'Decrease QA Cotton Shirt quantity' })
  await expect(decrease).toBeDisabled()
  qa.overrideApi('PATCH', '/cart/items/qa-cart-line-001', {
    status: 409,
    message: 'QA mock stock limit reached.',
  })
  await qa.page.getByRole('button', { name: 'Increase QA Cotton Shirt quantity' }).click()
  await expect(qa.page.getByRole('status')).toContainText('QA mock stock limit reached.')
  await expect(qa.page.locator('.cart-page-item .quantity-control span')).toHaveText('1')
  await qa.expectRequest('PATCH', '/cart/items/:id')
})

test('CC03 cart supports multiple lines, variants, subtotal, and removing one line', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([
    cartItem({ variantId: 'qa-red-variant', variantLabel: 'Color: Red' }),
    cartItem({
      id: 'qa-cart-line-002',
      productId: 'qa-product-002',
      name: 'QA Ceramic Mug',
      slug: 'qa-ceramic-mug',
      price: 399,
      numericPrice: 399,
      quantity: 1,
      stock: 0,
    }),
  ])
  await qa.goto('/cart')

  await expect(qa.page.locator('.cart-page-item')).toHaveCount(2)
  await expect(qa.page.getByText('Color: Red')).toBeVisible()
  await expect(qa.page.locator('.cart-page-item-total').first()).toContainText('1,598')
  await expect(qa.page.getByText('3 items', { exact: true }).first()).toBeVisible()
  await qa.page.locator('.cart-page-item').nth(1).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(qa.page.locator('.cart-page-item')).toHaveCount(1)
  await expect(qa.page.getByText('Color: Red')).toBeVisible()
})

test('CC04 adding the same listing product twice merges the line, and detail-page add remains available', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([])
  await qa.goto('/products')
  const addButton = qa.page.getByRole('button', { name: 'Add QA Cotton Shirt to cart' })
  await addButton.click()
  await expect(qa.page.getByRole('status').getByText('QA Cotton Shirt added to cart.')).toBeVisible()
  await addButton.click()
  await qa.expectRequest('POST', '/cart/items')
  await qa.goto('/cart')
  await expect(qa.page.locator('.cart-page-item')).toHaveCount(1)
  await expect(qa.page.locator('.cart-page-item .quantity-control span')).toHaveText('2')

  await qa.goto('/product/qa-cotton-shirt')
  await qa.page.getByRole('button', { name: /add to cart/i }).click()
  await expect(qa.page.locator('.toast')).toContainText('QA Cotton Shirt added to your cart')
  await qa.goto('/cart')
  await expect(qa.page.locator('.cart-page-item .quantity-control span')).toHaveText('3')
})

test('CC05 empty cart cannot proceed to checkout', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([])
  await qa.goto('/cart')
  await expect(qa.page.getByRole('heading', { name: 'Your bag is taking a little break.' })).toBeVisible()
  await qa.goto('/checkout')
  await expect(qa.page.getByRole('heading', { name: 'Add something lovely to get started.' })).toBeVisible()
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/orders')).toBe(false)
})

test('CC06 checkout validates contact details before attempting order creation', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/checkout')
  await expect(qa.page.getByRole('button', { name: /pay now/i })).toBeEnabled()
  const email = qa.page.getByLabel('Email address')
  await email.fill('not-an-email')
  await qa.page.getByRole('button', { name: /pay now/i }).click()
  await expect.poll(() => email.evaluate((input) => input.validity.typeMismatch)).toBe(true)
  await email.fill('qa-customer@example.invalid')
  const phone = qa.page.getByLabel('Phone number')
  await phone.fill('12345')
  await qa.page.getByRole('button', { name: /pay now/i }).click()
  await expect.poll(() => phone.evaluate((input) => input.validity.patternMismatch)).toBe(true)
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/orders')).toBe(false)
})

test('CC07 valid and invalid coupons update only fixture-backed checkout totals', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/checkout')
  const coupon = qa.page.getByLabel('Coupon code')
  await coupon.fill('BAD-CODE')
  await qa.page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(qa.page.getByText('QA mock coupon is invalid.')).toBeVisible()

  await coupon.fill('QA10')
  await qa.page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(qa.page.locator('.checkout-summary .coupon-form small[role="status"]')).toContainText(/discount of/i)
  await expect(qa.page.locator('.checkout-summary .summary-discount')).toContainText('100')
  await expect(totalFor(qa.page)).toContainText('1,498')
  await qa.page.getByRole('button', { name: 'Remove QA10' }).click()
  await expect(qa.page.locator('.checkout-summary .coupon-form small')).toContainText('Coupon removed.')
  await expect(totalFor(qa.page)).toContainText('1,598')
  expect(qa.unexpected).toEqual([])
})

test('CC08 standard delivery label follows server totals across coupon threshold boundaries', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem({ quantity: 1, numericPrice: 998, price: 998 })])
  await qa.goto('/checkout')
  await expect(totalFor(qa.page)).toContainText('998')

  const standardRate = qa.page.locator('.checkout-sections > section').nth(2).locator('.checkout-choice-list label').first().locator('b')
  await expect(standardRate).toContainText('Free')
  await qa.page.getByLabel(/express delivery/i).check()
  await expect(qa.page.locator('.checkout-summary .summary-line').filter({ hasText: 'Delivery' })).toContainText('100')
  await expect(totalFor(qa.page)).toContainText('1,098')
  await qa.page.getByLabel(/standard delivery/i).check()
  await expect(totalFor(qa.page)).toContainText('998')
  await qa.page.getByLabel('Coupon code').fill('QA10')
  await qa.page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(qa.page.locator('.checkout-summary .coupon-form small[role="status"]')).toContainText(/discount of/i)
  await expect(qa.page.locator('.checkout-summary .summary-line').filter({ hasText: 'Delivery' })).toContainText('50')
  await expect(standardRate).toContainText('50')
  await expect(standardRate).not.toContainText('Free')
  await expect(totalFor(qa.page)).toContainText('948')

  qa.mockApi.setCart([cartItem({ quantity: 1, numericPrice: 999, price: 999 })])
  await qa.page.reload()
  await qa.page.getByLabel('Coupon code').fill('QA10')
  await qa.page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(qa.page.locator('.checkout-summary .coupon-form small[role="status"]')).toContainText(/discount of/i)
  await expect(standardRate).toContainText('Free')
})

test('CC08a Express delivery is unavailable when Preview has no approved express fee', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem()])
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: true,
      codAvailable: false,
      codUnavailableReason: 'Cash on Delivery is unavailable because its fee is not configured.',
      freeShippingThreshold: null,
      shippingMethods: ['standard'],
      courierMethods: ['manual'],
      expressShippingConfigurationError: 'Express shipping fees are not configured for region IN:*.',
      shippingFees: { standard: 99, express: null },
    },
  })
  await qa.goto('/checkout')

  await expect(qa.page.getByRole('radio', { name: /express delivery/i })).toHaveCount(0)
  await expect(qa.page.locator('.checkout-loading-note')).toContainText('Express delivery is unavailable:')
  expect(qa.unexpected).toEqual([])
})

test('CC08c checkout keeps the item subtotal visible and resolves failed delivery totals on retry', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem()])
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: true,
      codAvailable: false,
      codUnavailableReason: 'Cash on Delivery is unavailable because its fee is not configured.',
      shippingMethods: ['standard'],
      courierMethods: ['manual'],
      shippingFees: { standard: 50, express: null },
    },
  })
  qa.overrideApi('POST', '/shipping/calculate', {
    status: 503,
    message: 'Shipping fees are not configured for region TN.',
  })
  await qa.goto('/checkout')

  await expect(qa.page.locator('.checkout-summary .summary-line').filter({ hasText: 'Subtotal' })).toContainText('1,598')
  await expect(qa.page.locator('.checkout-summary .summary-line').filter({ hasText: 'Delivery' })).toContainText('Unavailable')
  await expect(totalFor(qa.page)).toHaveText('Unavailable')
  await expect(qa.page.getByRole('alert')).toContainText('Shipping fees are not configured for region TN.')
  await expect(qa.page.getByRole('button', { name: /pay now/i })).toBeDisabled()

  qa.overrideApi('POST', '/shipping/calculate', {
    status: 200,
    data: {
      subtotal: 1598,
      discount: 0,
      shipping: 50,
      codFee: 0,
      total: 1648,
      deliveryMethod: 'standard',
      shippingBreakdown: [{ vendorId: null, vendorName: 'UVS Prime', shipping: 50 }],
      courierOptions: [{ method: 'manual', serviceable: true, supportsCod: false }],
      serviceability: { configured: true, serviceable: true },
    },
  })
  await qa.page.getByRole('button', { name: 'Retry delivery calculation' }).click()
  await expect(qa.page.locator('.checkout-summary .summary-line').filter({ hasText: 'Delivery' })).toContainText('50')
  await expect(totalFor(qa.page)).toContainText('1,648')
  expect(qa.unexpected).toEqual([])
})

test('CC08d checkout waits for a complete PIN before refreshing location-specific options', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem()])
  let partialPincodeRequests = 0
  let completePincodeRequests = 0
  await qa.page.route('**/api/checkout/options*', async (route) => {
    const requestedPincode = new URL(route.request().url()).searchParams.get('pincode')
    if (requestedPincode && !/^\d{6}$/.test(requestedPincode)) partialPincodeRequests += 1
    if (requestedPincode && /^\d{6}$/.test(requestedPincode)) completePincodeRequests += 1
    await route.fallback()
  })
  await qa.goto('/checkout')
  const savedAddress = qa.page.getByLabel('Select a saved delivery address')
  await expect(savedAddress).toBeVisible()
  await savedAddress.selectOption('')
  const pincode = qa.page.getByRole('textbox', { name: 'PIN code' })
  await expect(pincode).toBeVisible()
  await pincode.fill('623')
  await qa.page.waitForTimeout(100)
  expect(partialPincodeRequests).toBe(0)

  await pincode.fill('623707')
  await expect.poll(() => completePincodeRequests).toBeGreaterThan(0)
  expect(qa.unexpected).toEqual([])
})

test('CC08b Razorpay Checkout script can be retried after a load failure', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([cartItem()])
  const order = {
    ...structuredClone(MOCK_ORDER),
    id: 'qa-order-razorpay-loader',
    orderNumber: 'UVS-QA-RAZORPAY-LOADER',
    paymentMethod: 'online',
    paymentStatus: 'processing',
    status: 'pending',
  }
  const payment = {
    provider: 'razorpay',
    attemptId: 'qa-payment-attempt',
    orderNumber: order.orderNumber,
    razorpayOrderId: 'order_test_qa',
    keyId: 'rzp_test_fixture',
    amount: 159800,
    currency: 'INR',
  }
  qa.overrideApi('POST', '/orders', { status: 200, data: { order, payment } })
  qa.overrideApi('POST', `/orders/${order.id}/payment/retry`, { status: 200, data: { payment } })
  let scriptAttempts = 0
  await qa.page.route('https://checkout.razorpay.com/v1/checkout.js', async (route) => {
    scriptAttempts += 1
    if (scriptAttempts === 1) {
      await route.abort()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: scriptAttempts === 2
        ? 'window.__qaRazorpayLoadedWithoutConstructor = true'
        : 'window.Razorpay = function () { this.on = function () {}; this.open = function () { window.__qaRazorpayOpened = true } }',
    })
  })

  await qa.goto('/checkout')
  await qa.page.getByLabel(/online payment/i).check()
  await qa.page.getByRole('button', { name: /pay now/i }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Razorpay Checkout could not be loaded')
  await expect(qa.page.locator('script[src="https://checkout.razorpay.com/v1/checkout.js"]')).toHaveCount(0)

  await qa.page.getByRole('button', { name: /retry payment/i }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Razorpay Checkout could not be loaded')
  await expect(qa.page.locator('script[src="https://checkout.razorpay.com/v1/checkout.js"]')).toHaveCount(0)

  await qa.page.getByRole('button', { name: /retry payment/i }).click()
  await expect.poll(() => qa.page.evaluate(() => window.__qaRazorpayOpened === true)).toBe(true)
  expect(scriptAttempts).toBe(3)
  expect(qa.unexpected).toEqual([])
})

test('CC09 unserviceable saved address blocks order submission and reports the result', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/addresses', {
    status: 200,
    data: [{ ...MOCK_ADDRESS, pincode: '000000' }],
  })
  await qa.goto('/checkout')
  await expect(qa.page.getByText('Delivery is not available to this PIN code.')).toBeVisible()
  await expect(qa.page.getByRole('button', { name: /pay now/i })).toBeDisabled()
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/orders')).toBe(false)
})

test('CC10 rejected order submission is explicit and does not navigate away', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('POST', '/orders', {
    status: 409,
    message: 'QA mock product is unavailable.',
  })
  await qa.goto('/checkout')
  await qa.page.getByLabel('Select a saved delivery address').selectOption('qa-address-001')
  await qa.page.getByRole('button', { name: /pay now/i }).click()
  await expect(qa.page.getByText('QA mock product is unavailable.')).toBeVisible()
  await expect(qa.page).toHaveURL(/\/checkout$/)
})

test('CC11 checkout payment and summary controls support keyboard focus and remain isolated', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/checkout')
  const coupon = qa.page.getByLabel('Coupon code')
  await coupon.focus()
  await coupon.fill('QA10')
  await qa.page.keyboard.press('Tab')
  const apply = qa.page.getByRole('button', { name: 'Apply', exact: true })
  await expect(apply).toBeFocused()
  const focusOutline = await apply.evaluate((button) => getComputedStyle(button).outlineStyle)
  expect(focusOutline).not.toBe('none')
  const codOption = qa.page.getByLabel(/cash on delivery/i)
  await expect(codOption).toBeDisabled()
  await expect(qa.page.locator('.checkout-choice-list label').filter({ has: codOption }))
    .toContainText('fee is not configured')
  expect(qa.consoleErrors).toEqual([])
})

test('COD confirmation renders and its online and COD actions select only the confirmed method', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: true,
      codAvailable: true,
      shippingMethods: ['standard'],
      courierMethods: ['shiprocket'],
      shippingFees: { standard: 50, express: null },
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

  const codPayment = qa.page.getByRole('radio', { name: /^Cash on delivery/i })
  await expect(codPayment).toBeEnabled()
  await codPayment.click()
  await expect(codPayment).not.toBeChecked()
  const dialog = qa.page.getByRole('dialog', { name: 'Prefer a More Convenient Checkout?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Continue with Online Payment')).toBeEnabled()
  await dialog.getByRole('button', { name: 'Continue with Online Payment' }).click()
  await expect(dialog).toBeHidden()
  await expect(qa.page.getByLabel(/online payment/i)).toBeChecked()

  await codPayment.click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Continue with Cash on Delivery' }).click()
  await expect(dialog).toBeHidden()
  await expect(codPayment).toBeChecked()
  expect(qa.unexpected).toEqual([])
})

test('COD confirmation keeps COD selectable when online payment is unavailable', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: false,
      onlinePaymentUnavailableReason: 'Online payment is temporarily unavailable. Choose Cash on Delivery to continue.',
      codAvailable: true,
      shippingMethods: ['standard'],
      courierMethods: ['shiprocket'],
      shippingFees: { standard: 50, express: null },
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

  const codPayment = qa.page.getByRole('radio', { name: /^Cash on delivery/i })
  await expect(codPayment).toBeEnabled()
  await expect(qa.page.getByRole('radio', { name: /^Online payment/i })).toBeDisabled()
  await codPayment.click()
  const dialog = qa.page.getByRole('dialog', { name: 'Prefer a More Convenient Checkout?' })
  await expect(dialog).toBeVisible()
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  await expect(dialog.getByRole('button', { name: 'Continue with Online Payment' })).toBeDisabled()
  await expect(dialog.getByRole('status')).toContainText('Online payment is temporarily unavailable')
  const continueCod = dialog.getByRole('button', { name: 'Continue with Cash on Delivery' })
  await expect(continueCod).toBeEnabled()
  await continueCod.click()
  await expect(dialog).toBeHidden()
  await expect(codPayment).toBeChecked()
  await expect(qa.page.getByRole('radio', { name: /^Online payment/i })).toBeDisabled()
  expect(qa.unexpected).toEqual([])
})

test('COD payment cannot be selected when the backend quote marks it ineligible', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/checkout/options', {
    status: 200,
    data: {
      onlinePaymentAvailable: true,
      codAvailable: true,
      shippingMethods: ['standard'],
      courierMethods: ['shiprocket'],
      shippingFees: { standard: 50, express: null },
    },
  })
  qa.overrideApi('POST', '/shipping/calculate', {
    status: 200,
    data: {
      subtotal: 3001,
      discount: 0,
      shipping: 0,
      codFee: 0,
      total: 3001,
      codEligibility: {
        eligible: false,
        reason: 'Cash on Delivery is available for orders up to ₹3,000. Please choose online payment to complete this order.',
      },
      courierOptions: [{ method: 'shiprocket', serviceable: true, supportsCod: true }],
      serviceability: { configured: true, serviceable: true },
    },
  })
  await qa.goto('/checkout')

  const codPayment = qa.page.getByRole('radio', { name: /^Cash on delivery/i })
  await expect(codPayment).toBeDisabled()
  await expect(qa.page.locator('.checkout-choice-list label').filter({ has: codPayment }))
    .toContainText('Cash on Delivery is available for orders up to ₹3,000')
  expect(qa.unexpected).toEqual([])
})

test('CC12 delayed checkout submission cannot create duplicate mock orders', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('POST', '/orders', {
    status: 409,
    message: 'QA mock submission rejected for duplicate protection.',
    delayMs: 250,
  })
  await qa.goto('/checkout')
  await qa.page.getByRole('button', { name: /pay now/i }).click()
  const placeOrder = qa.page.getByRole('button', { name: /processing/i })
  await expect(placeOrder).toBeDisabled()
  await qa.expectRequest('POST', '/orders')
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/orders')).toHaveLength(1)
  await expect(qa.page.getByRole('alert')).toContainText('QA mock submission rejected for duplicate protection.')
  await expect(qa.page).toHaveURL(/\/checkout$/)
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/orders')).toHaveLength(1)
})

test('CC13 saved address loading, API error, and retry are visible', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/addresses', {
    status: 200,
    data: [MOCK_ADDRESS],
    delayMs: 250,
  })
  await qa.goto('/checkout')
  await expect(qa.page.locator('.checkout-section:nth-of-type(2) .checkout-loading-note')).toBeVisible()
  await expect(qa.page.getByLabel('Select a saved delivery address')).toHaveValue('qa-address-001')

  qa.overrideApi('GET', '/addresses', {
    status: 503,
    message: 'QA mock addresses are temporarily unavailable.',
  })
  await qa.page.reload()
  await expect(qa.page.locator('.checkout-section:nth-of-type(2) [role="alert"]'))
    .toContainText('QA mock addresses are temporarily unavailable.')
  qa.overrideApi('GET', '/addresses', {
    status: 200,
    data: [MOCK_ADDRESS],
  })
  await qa.page.getByRole('button', { name: 'Retry loading addresses' }).click()
  await expect(qa.page.getByLabel('Select a saved delivery address')).toHaveValue('qa-address-001')
  await qa.expectRequest('GET', '/addresses')
})

test('CC14 missing product images and long names remain readable in cart and checkout', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.page.setViewportSize({ width: 320, height: 900 })
  qa.mockApi.setCart([cartItem({
    image: null,
    name: 'QA Fictional Product With a Very Long Name That Must Wrap Without Clipping',
    quantity: 1,
  })])

  await qa.goto('/cart')
  await expect(qa.page.locator('.cart-page-item .product-image-placeholder')).toHaveText('NO IMAGE')
  await expect(qa.page.locator('.cart-page-item img')).toHaveCount(0)
  await expect(qa.page.locator('.cart-product-name')).toContainText('Very Long Name')
  await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  await qa.goto('/checkout')
  await expect(qa.page.locator('.checkout-item-image-placeholder')).toHaveText('NO IMAGE')
  await expect(qa.page.locator('.checkout-item img')).toHaveCount(0)
  await expect(qa.page.locator('.checkout-item strong')).toContainText('Very Long Name')
  await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  expect(qa.pageErrors).toEqual([])
  expect(qa.consoleErrors).toEqual([])
})

test('CC15 separate product variants stay separate while duplicate variants merge', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([])
  qa.mockApi.setProducts([variableProduct()])
  await qa.goto('/product/qa-variable-shirt')

  await qa.page.getByRole('button', { name: 'Red', exact: true }).click()
  await qa.page.getByRole('button', { name: 'Add to Cart', exact: true }).click()
  await expect(qa.page.locator('.toast')).toContainText('QA Variable Shirt added to your cart')
  await qa.page.getByRole('button', { name: 'Blue', exact: true }).click()
  await qa.page.getByRole('button', { name: 'Add to Cart', exact: true }).click()
  await qa.page.getByRole('button', { name: 'Red', exact: true }).click()
  await qa.page.getByRole('button', { name: 'Add to Cart', exact: true }).click()

  await qa.goto('/cart')
  await expect(qa.page.locator('.cart-page-item')).toHaveCount(2)
  await expect(qa.page.getByText('Red', { exact: true })).toBeVisible()
  await expect(qa.page.getByText('Blue', { exact: true })).toBeVisible()
  await expect(qa.page.locator('.cart-page-item').filter({ hasText: 'Red' }).locator('.quantity-control span')).toHaveText('2')
  await expect(qa.page.locator('.cart-page-item').filter({ hasText: 'Blue' }).locator('.cart-item-unit-price')).toContainText('899')
})

test('CC16 out-of-stock products cannot be added to the cart', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.mockApi.setCart([])
  await qa.goto('/products?category=qa-home')
  const addButton = qa.page.getByRole('button', { name: 'Add QA Ceramic Mug to cart' })
  await expect(qa.page.getByText('Out of stock').first()).toBeVisible()
  await expect(addButton).toBeDisabled()
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/cart/items')).toBe(false)
})

test('CC17 guest cart is preserved behind the existing sign-in checkout flow', async ({ qa }) => {
  await qa.goto('/products')
  await qa.page.getByRole('button', { name: 'Add QA Cotton Shirt to cart' }).click()
  await qa.page.goto('/checkout')
  await expect(qa.page.getByRole('heading', { name: 'Sign in to complete your order.' })).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await qa.page.getByRole('button', { name: 'Sign in' }).click()
  await expect(qa.page).toHaveURL(/\/login$/)
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/orders')).toBe(false)
})

test('CC18 address form validates the PIN locally and surfaces a mocked save error', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/checkout')
  await qa.page.getByRole('button', { name: '+ Add delivery address' }).click()
  const form = qa.page.locator('.account-address-form')
  await form.getByLabel('Full name').fill('QA Recipient')
  await form.getByLabel('Phone number').fill('+910000000001')
  await form.getByLabel('Address line').fill('200 Fictional QA Road')
  await form.getByLabel('Locality / area').fill('QA District')
  await form.getByLabel('City').fill('Mock City')
  await form.getByLabel('State').fill('Test State')
  const pincode = form.getByLabel('PIN code')
  await pincode.fill('12345')
  await form.getByRole('button', { name: 'Add address' }).click()
  await expect.poll(() => pincode.evaluate((input) => input.validity.patternMismatch)).toBe(true)
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/addresses')).toBe(false)

  qa.overrideApi('POST', '/addresses', {
    status: 422,
    message: 'QA mock address validation failed.',
  })
  await pincode.fill('600001')
  await form.getByRole('button', { name: 'Add address' }).click()
  await expect(qa.page.getByText('QA mock address validation failed.')).toBeVisible()
  await qa.expectRequest('POST', '/addresses')
})

for (const width of [320, 390, 430, 768, 1024, 1440]) {
  test(`CC-R${width} cart, checkout, and order success fit the viewport`, async ({ qa }, testInfo) => {
    await qa.seedIdentity('customer')
    await qa.page.setViewportSize({ width, height: 900 })
    qa.mockApi.setCart([
      cartItem({ variantLabel: 'Color: QA Blue' }),
      cartItem({
        id: 'qa-cart-line-002',
        productId: 'qa-product-002',
        name: 'QA Ceramic Mug',
        slug: 'qa-ceramic-mug',
        price: 399,
        numericPrice: 399,
        quantity: 1,
        stock: 0,
      }),
    ])

    await qa.goto('/cart')
    await expect(qa.page.getByRole('heading', { name: 'Your shopping bag.' })).toBeVisible()
    await expect(qa.page.locator('.cart-page-item')).toHaveCount(2)
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    const cartTargets = await qa.page.locator('.cart-page-actions button').evaluateAll((buttons) => buttons.map((button) => {
      const { width: targetWidth, height: targetHeight } = button.getBoundingClientRect()
      return { label: button.getAttribute('aria-label') || button.textContent.trim(), width: targetWidth, height: targetHeight }
    }))
    expect(cartTargets.filter((target) => target.width < 44 || target.height < 44), JSON.stringify(cartTargets)).toEqual([])
    await expect(qa.page.locator('.cart-page-item img')).toHaveCount(2)
    await expect.poll(() => qa.page.locator('.cart-page-item img').evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0))).toBe(true)
    await qa.page.screenshot({ path: testInfo.outputPath('cart.png'), fullPage: true })

    await qa.goto('/checkout')
    await expect(qa.page.getByRole('heading', { name: 'Let’s get it to you.' })).toBeVisible()
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    const checkoutTargets = await qa.page.locator(
      '.checkout-item .quantity-control button, .checkout-summary .coupon-form input, .checkout-summary .coupon-form button, .checkout-summary .checkout-link, .checkout-add-address',
    ).evaluateAll((elements) => elements.map((element) => {
      const { width: targetWidth, height: targetHeight } = element.getBoundingClientRect()
      return { label: element.getAttribute('aria-label') || element.textContent.trim(), width: targetWidth, height: targetHeight }
    }))
    expect(checkoutTargets.filter((target) => target.width < 44 || target.height < 44), JSON.stringify(checkoutTargets)).toEqual([])
    await expect(qa.page.locator('.checkout-item img')).toHaveCount(2)
    await expect.poll(() => qa.page.locator('.checkout-item img').evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0))).toBe(true)
    await qa.page.screenshot({ path: testInfo.outputPath('checkout.png'), fullPage: true })

    await qa.context.addInitScript((order) => {
      localStorage.setItem('uvsprime_order', JSON.stringify(order))
    }, { ...MOCK_ORDER, userId: 'qa-customer-001' })
    await qa.goto('/order-success')
    await expect(qa.page.getByRole('heading', { name: /order.*confirmed|payment confirmation pending|order confirmation/i })).toBeVisible()
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await qa.page.screenshot({ path: testInfo.outputPath('order-success.png'), fullPage: true })
    expect(qa.unexpected).toEqual([])
    expect(qa.pageErrors).toEqual([])
    expect(qa.consoleErrors).toEqual([])
  })
}
