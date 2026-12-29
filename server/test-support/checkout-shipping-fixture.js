export function isIsolatedCheckoutDatabase() {
  try {
    const url = new URL(process.env.DATABASE_URL)
    return process.env.UVS_ISOLATED_CHECKOUT_TESTS === '1'
      && process.env.NODE_ENV === 'test'
      && ['postgres:', 'postgresql:'].includes(url.protocol)
      && ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/uvs_checkout_test_[a-f0-9]+$/.test(url.pathname)
      && !url.hash
      && ![...url.searchParams.keys()].some((key) => /^(host|hostaddr|port|dbname|user|password|service|options)$/i.test(key))
  } catch {
    return false
  }
}

export async function installCheckoutShippingFixture(context, prisma) {
  if (!isIsolatedCheckoutDatabase()) throw new Error('An isolated checkout test database is required.')
  const keys = ['SHIPPING_MODE', 'SHIPROCKET_TOKEN', 'SHIPROCKET_API_URL', 'SHIPROCKET_PICKUP_PINCODE',
    'SHIPROCKET_PICKUP_LOCATION', 'SHIPROCKET_COD_SHIPMENT_ENABLED', 'EMAIL_MODE', 'BROWSER_NOTIFICATION_MODE']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  Object.assign(process.env, {
    SHIPPING_MODE: 'shiprocket', SHIPROCKET_TOKEN: 'synthetic-test-token',
    SHIPROCKET_API_URL: 'https://shiprocket.fixture.invalid', SHIPROCKET_PICKUP_PINCODE: '560001',
    SHIPROCKET_PICKUP_LOCATION: 'Test', SHIPROCKET_COD_SHIPMENT_ENABLED: 'true',
    EMAIL_MODE: 'mock', BROWSER_NOTIFICATION_MODE: 'mock',
  })
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input))
    if (['localhost', '127.0.0.1'].includes(url.hostname)) return originalFetch(input, options)
    if (url.origin !== 'https://shiprocket.fixture.invalid') throw new Error('External network is disabled in checkout tests.')
    if (url.pathname === '/courier/serviceability/') {
      const serviceable = url.searchParams.get('delivery_postcode') !== '799999'
      return Response.json({ data: { available_courier_companies: serviceable
        ? [{ courier_company_id: 1, courier_name: 'Fixture Courier', estimated_delivery_days: 3 }] : [] } })
    }
    if (url.pathname === '/orders/create/adhoc') return Response.json({ shipment_id: 'fixture-shipment' })
    if (url.pathname === '/courier/assign/awb') return Response.json({ response: { data: {
      awb_code: 'UVS-MOCK-FIXTURE', courier_name: 'Fixture Courier',
    } } })
    throw new Error('Unexpected Shiprocket fixture request.')
  }
  await prisma.shippingProviderConfig.upsert({
    where: { id: 'default' },
    create: { id: 'default', shiprocketEnabled: true, manualCourierEnabled: false },
    update: { shiprocketEnabled: true, manualCourierEnabled: false },
  })
  await prisma.shippingConfig.upsert({
    where: { id: 'default' },
    create: { id: 'default', standardFee: 99, expressFee: 199, codFee: 0, freeThreshold: 899 },
    update: { standardFee: 99, expressFee: 199, codFee: 0, freeThreshold: 899 },
  })
  await prisma.coupon.upsert({
    where: { code: 'WELCOME10' },
    create: { code: 'WELCOME10', type: 'percentage', value: 10, minOrderAmount: 0, maxDiscount: 500 },
    update: {},
  })
}
