import { prisma } from './db.js'
import { mockCodEnabled } from './cod-eligibility.js'
export { mockCodEnabled } from './cod-eligibility.js'
import { randomUUID } from 'node:crypto'
import { dispatchOrderNotifications } from './order-notifications.js'
import { PROVIDER_OUTCOMES } from './provider-outcomes.js'
import { safeErrorMetadata } from './safe-log-metadata.js'
import { nextOrderStatusFromShipmentEvent } from './shipping-status.js'
import { synchronizeVendorOrderDelivery } from './vendor-order-routing.js'

let cachedToken = null
let tokenExpiresAt = 0

function shippingError(message, status = 503) {
  const error = new Error(message)
  error.status = status
  return error
}

function apiBase() {
  return (process.env.SHIPROCKET_API_URL || 'https://apiv2.shiprocket.in/v1/external').replace(/\/+$/, '')
}

export function shiprocketEnabled() {
  return Boolean(process.env.SHIPROCKET_TOKEN || (process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD))
}

export function shippingMode() {
  const mode = process.env.SHIPPING_MODE || 'mock'
  if (mode !== 'mock' && mode !== 'shiprocket') {
    throw shippingError('SHIPPING_MODE must be either "mock" or "shiprocket".', 503)
  }
  return mode
}

export function mockShippingAllowed(env = process.env) {
  if (env.VERCEL_ENV === 'production') return false
  if (env.NODE_ENV !== 'production') return true
  // Vercel Preview runs with NODE_ENV=production for build parity.
  // Allow simulated shipping only when explicitly authorized for Preview.
  return env.VERCEL_ENV === 'preview' && env.ALLOW_PREVIEW_MOCK_SHIPPING === 'true'
}

export function shippingAvailable() {
  const mode = shippingMode()
  return mode === 'mock' ? mockShippingAllowed() : shiprocketEnabled()
}


export async function getShippingProviderSettings(client = prisma) {
  const config = typeof client.shippingProviderConfig?.findUnique === 'function'
    ? await client.shippingProviderConfig.findUnique({ where: { id: 'default' } })
    : null
  return config
    ? {
        configured: true,
        shiprocketEnabled: config.shiprocketEnabled,
        manualCourierEnabled: config.manualCourierEnabled,
      }
    : {
        configured: false,
        shiprocketEnabled: shippingAvailable(),
        manualCourierEnabled: false,
      }
}

export async function checkCourierMethods(
  { pincode, weight, cod = false },
  { client = prisma } = {},
) {
  if (!/^[1-8]\d{5}$/.test(String(pincode || ''))) {
    throw shippingError('Enter a valid Indian delivery PIN code.', 400)
  }
  const settings = await getShippingProviderSettings(client)
  const options = []
  let shiprocketCheckError = false
  if (settings.shiprocketEnabled) {
    if (!shippingAvailable()) {
      options.push({ method: 'shiprocket', enabled: true, serviceable: false, configured: false })
    } else {
      try {
        const result = await checkServiceability({ pincode, weight, cod })
        const estimatedDeliveryDays = result.courier?.estimated_delivery_days
        options.push({
          method: 'shiprocket',
          enabled: true,
          serviceable: result.configured && result.serviceable,
          supportsCod: cod && (shippingMode() === 'shiprocket' || mockCodEnabled())
            && result.configured && result.serviceable,
          configured: result.configured,
          courier: result.courier?.courier_name || null,
          estimatedDeliveryDays: estimatedDeliveryDays !== null
            && estimatedDeliveryDays !== undefined
            && Number.isInteger(Number(estimatedDeliveryDays))
            && Number(estimatedDeliveryDays) > 0
            ? Number(estimatedDeliveryDays)
            : null,
        })
      } catch (error) {
        if (!settings.manualCourierEnabled) throw error
        shiprocketCheckError = true
        options.push({ method: 'shiprocket', enabled: true, serviceable: false, configured: false })
      }
    }
  }
  if (settings.manualCourierEnabled) {
    options.push({
      method: 'manual',
      enabled: true,
      serviceable: true,
      supportsCod: false,
      configured: true,
      courier: null,
      estimatedDeliveryDays: null,
    })
  }
  return {
    configured: settings.shiprocketEnabled || settings.manualCourierEnabled,
    serviceable: options.some((option) => option.serviceable),
    options,
    shiprocketCheckError,
  }
}

export async function resolveCourierMethod(
  { method, pincode, weight, cod = false },
  { client = prisma } = {},
) {
  if (cod && !createCodShipmentEnabled()) {
    throw shippingError('Cash on Delivery shipment creation is disabled for this environment.', 422)
  }
  const result = await checkCourierMethods({ pincode, weight, cod }, { client })
  const selected = method
    ? result.options.find((option) => option.method === method
      && option.serviceable
      && (!cod || option.supportsCod))
    : result.options.find((option) => option.method === 'shiprocket'
      && option.serviceable
      && (!cod || option.supportsCod))
      || result.options.find((option) => option.method === 'manual'
        && option.serviceable
        && (!cod || option.supportsCod))
  if (!selected) {
    const error = shippingError(
      cod
        ? 'Cash on Delivery is unavailable for this courier or delivery PIN code.'
        : method === 'manual'
        ? 'Manual Courier is not enabled for checkout.'
        : method === 'shiprocket'
          ? 'Shiprocket is unavailable for this delivery PIN code.'
          : 'No enabled courier can deliver to this PIN code.',
      result.configured ? 422 : 503,
    )
    error.courierOptions = result.options
    throw error
  }
  return selected.method
}

export function codEnabled() {
  return process.env.COD_ENABLED !== 'false'
}

export function createCodShipmentEnabled() {
  return process.env.SHIPROCKET_COD_SHIPMENT_ENABLED !== 'false'
}

async function shiprocketRequest(path, { method = 'GET', body, token, beforeProviderCall } = {}) {
  await beforeProviderCall?.()
  let response
  try {
    response = await fetch(`${apiBase()}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    })
  } catch (error) {
    console.error('Shiprocket request failed.', safeErrorMetadata(error))
    throw shippingError('Shipping services are temporarily unavailable. Your order has been saved.')
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    console.error('Shiprocket returned an unsuccessful response.', safeErrorMetadata({ status: response.status }))
    throw shippingError('Shipping services could not complete this request. Please try again later.')
  }
  return payload
}

async function getToken(beforeProviderCall) {
  if (cachedToken && tokenExpiresAt > Date.now() + 60000) return cachedToken
  if (process.env.SHIPROCKET_TOKEN) return process.env.SHIPROCKET_TOKEN
  if (!shiprocketEnabled()) throw shippingError('Shipping service credentials are not configured.')
  const payload = await shiprocketRequest('/auth/login', {
    method: 'POST',
    body: { email: process.env.SHIPROCKET_EMAIL, password: process.env.SHIPROCKET_PASSWORD },
    beforeProviderCall,
  })
  if (!payload?.token) throw shippingError('Shipping service authentication failed.')
  cachedToken = payload.token
  tokenExpiresAt = Date.now() + 9 * 24 * 60 * 60 * 1000
  return cachedToken
}

function availableCouriers(payload) {
  const companies = payload?.data?.available_courier_companies
    || payload?.available_courier_companies
    || []
  if (!Array.isArray(companies)) throw shippingError('The courier returned an invalid availability response.')
  return companies.filter((courier) => courier?.courier_company_id)
}

function packageWeightKg(weight = process.env.SHIPROCKET_DEFAULT_WEIGHT_KG) {
  return Math.max(0.1, Number(weight) || 0.5)
}

export async function assignShipmentAwb(shipmentId, courierId, { beforeProviderCall } = {}) {
  const token = await getToken(beforeProviderCall)
  const assigned = await shiprocketRequest('/courier/assign/awb', {
    method: 'POST',
    token,
    body: { shipment_id: shipmentId, courier_id: Number(courierId) },
    beforeProviderCall,
  })
  const details = assigned?.response?.data || assigned?.data || assigned
  return {
    awbCode: details?.awb_code ? String(details.awb_code) : null,
    courierName: details?.courier_name || null,
    trackingUrl: details?.tracking_url || null,
    shipmentStatus: details?.status ? String(details.status) : 'created',
  }
}

export async function checkServiceability(
  { pincode, weight, cod = false },
  { beforeProviderCall } = {},
) {
  if (shippingMode() === 'mock') {
    if (!mockShippingAllowed()) return { configured: false, serviceable: false, courier: null }
    const unavailable = (process.env.MOCK_SHIPPING_UNSERVICEABLE_PINCODES || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
    const serviceable = /^\d{6}$/.test(String(pincode)) && !unavailable.includes(String(pincode))
    return {
      configured: true,
      serviceable,
      courier: serviceable ? {
        courier_company_id: 'mock-courier',
        courier_name: 'Standard Courier',
        estimated_delivery_days: 3,
        rate: cod ? 99 : 79,
      } : null,
    }
  }
  if (!shiprocketEnabled()) return { configured: false, serviceable: false, courier: null }
  const pickupPincode = process.env.SHIPROCKET_PICKUP_PINCODE
  if (!pickupPincode) throw shippingError('Shipping service pickup location is not configured.')
  const token = await getToken(beforeProviderCall)
  const query = new URLSearchParams({
    pickup_postcode: pickupPincode,
    delivery_postcode: pincode,
    weight: String(packageWeightKg(weight)),
    cod: cod ? '1' : '0',
  })
  const payload = await shiprocketRequest(`/courier/serviceability/?${query}`, { token, beforeProviderCall })
  // Shiprocket filters by the requested payment mode. Respect explicit exclusions in mixed results.
  const courier = availableCouriers(payload).find((company) =>
    !cod || company.cod === undefined || [true, 1, '1', 'true'].includes(company.cod))
  return { configured: true, serviceable: Boolean(courier), courier }
}

export async function createShipment(
  order,
  onShipmentCreated = async () => {},
  { beforeProviderCall } = {},
) {
  if (shippingMode() === 'mock') {
    if (!mockShippingAllowed()) {
      throw shippingError('Mock shipments are disabled in production.')
    }
    const serviceability = order.courierId
      ? { serviceable: true, courier: { courier_company_id: order.courierId, courier_name: order.courierName } }
      : await checkServiceability({
        pincode: order.shippingAddress.pincode,
        cod: order.paymentMethod === 'cod',
      })
    if (!serviceability.serviceable) {
      const error = new Error('No courier is available for this delivery PIN code.')
      error.status = 422
      throw error
    }
    const shipmentId = `mock_shipment_${randomUUID()}`
    await onShipmentCreated({ shipmentId, shipmentStatus: 'created' })
    return {
      enabled: true,
      shipmentId,
      awbCode: `UVS-MOCK-${order.orderNumber}`,
      courierId: String(serviceability.courier.courier_company_id),
      courierName: serviceability.courier.courier_name,
      trackingUrl: null,
      shipmentStatus: 'created',
    }
  }
  if (!shiprocketEnabled() && !process.env.SHIPROCKET_TOKEN) return { enabled: false }
  const pickupLocation = process.env.SHIPROCKET_PICKUP_LOCATION
  if (!pickupLocation || !process.env.SHIPROCKET_PICKUP_PINCODE) {
    throw shippingError('Shipping service pickup location is not configured.')
  }
  const address = order.shippingAddress
  const weight = packageWeightKg()
  const serviceability = order.courierId
    ? { serviceable: true, courier: { courier_company_id: Number(order.courierId), courier_name: order.courierName } }
    : await checkServiceability(
      { pincode: address.pincode, weight, cod: order.paymentMethod === 'cod' },
      { beforeProviderCall },
    )
  if (!serviceability.serviceable) {
    const error = new Error('No courier is available for this delivery PIN code.')
    error.status = 422
    throw error
  }

  const token = await getToken(beforeProviderCall)
  const nameParts = String(address.fullName).trim().split(/\s+/)
  const shipment = await shiprocketRequest('/orders/create/adhoc', {
    method: 'POST',
    token,
    beforeProviderCall,
    body: {
      order_id: order.orderNumber,
      order_date: new Date(order.createdAt).toISOString().slice(0, 19).replace('T', ' '),
      pickup_location: pickupLocation,
      ...(process.env.SHIPROCKET_CHANNEL_ID ? { channel_id: process.env.SHIPROCKET_CHANNEL_ID } : {}),
      billing_customer_name: nameParts.shift() || address.fullName,
      billing_last_name: nameParts.join(' '),
      billing_address: address.line1,
      billing_address_2: address.locality || '',
      billing_city: address.city,
      billing_pincode: address.pincode,
      billing_state: address.state,
      billing_country: 'India',
      billing_email: order.contactEmail,
      billing_phone: address.phone,
      shipping_is_billing: true,
      order_items: order.items.map((item) => ({
        name: item.productName,
        sku: item.productSlug,
        units: item.quantity,
        selling_price: Number(item.unitPrice),
      })),
      payment_method: order.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
      sub_total: Number(order.subtotal),
      length: Number(process.env.SHIPROCKET_PACKAGE_LENGTH_CM) || 20,
      breadth: Number(process.env.SHIPROCKET_PACKAGE_BREADTH_CM) || 15,
      height: Number(process.env.SHIPROCKET_PACKAGE_HEIGHT_CM) || 10,
      weight,
    },
  })
  const shipmentId = shipment?.shipment_id
  if (!shipmentId) throw shippingError('Shipping provider did not create a shipment.')
  await onShipmentCreated({ shipmentId: String(shipmentId), shipmentStatus: 'created' })

  let awb = null
  try {
    awb = await assignShipmentAwb(
      shipmentId,
      serviceability.courier.courier_company_id,
      { beforeProviderCall },
    )
  } catch (error) {
    if (error?.code === 'OUTBOX_LEASE_UNCERTAIN') throw error
    console.error('Shipment was created but AWB assignment failed.', safeErrorMetadata(error))
  }
  return {
    enabled: true,
    shipmentId: String(shipmentId),
    awbCode: awb?.awbCode || null,
    courierName: awb?.courierName || serviceability.courier.courier_name || null,
    trackingUrl: awb?.trackingUrl || null,
    shipmentStatus: awb?.shipmentStatus || 'created',
  }
}

function vendorOrderSubtotal(items = []) {
  let totalPaise = 0
  for (const item of items) {
    if (item?.lineTotal !== undefined && item?.lineTotal !== null) {
      const line = Number(item.lineTotal)
      if (!Number.isFinite(line) || line < 0) return null
      totalPaise += Math.round(line * 100)
    } else {
      const unitPrice = Number(item?.unitPrice)
      const quantity = Number(item?.quantity)
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(quantity) || quantity < 0) return null
      totalPaise += Math.round(unitPrice * 100) * quantity
    }
  }
  return totalPaise / 100
}

async function createVendorShipment(order, vendorOrder, { client = prisma, beforeProviderCall } = {}) {
  const providerOrderReference = `${order.orderNumber}-V${vendorOrder.id.slice(-8)}`
  const record = await client.vendorShipment.upsert({
    where: { vendorOrderId: vendorOrder.id },
    create: {
      vendorOrderId: vendorOrder.id,
      orderId: order.id,
      vendorId: vendorOrder.vendorId,
      method: 'shiprocket',
      status: 'pending_dispatch',
      providerOrderReference,
    },
    update: {},
  })
  if (record.method !== 'shiprocket') {
    throw shippingError('The vendor shipment method does not match the confirmed checkout method.', 409)
  }
  if (record.shipmentId) return false
  const claim = await client.vendorShipment.updateMany({
    where: {
      id: record.id,
      shipmentId: null,
      OR: [
        { status: 'pending_dispatch' },
        { status: 'failed' },
        { status: 'creating', updatedAt: { lt: new Date(Date.now() - 15 * 60 * 1000) } },
      ],
    },
    data: { status: 'creating', shipmentError: null },
  })
  if (!claim.count) return false
  const vendorSubtotal = vendorOrderSubtotal(vendorOrder.items)
  const vendorShipmentOrder = {
    ...order,
    orderNumber: providerOrderReference,
    items: vendorOrder.items,
    ...(vendorSubtotal !== null ? { subtotal: vendorSubtotal } : {}),
    courierId: null,
    courierName: null,
  }
  try {
    const shipment = await createShipment(vendorShipmentOrder, async ({ shipmentId, shipmentStatus }) => {
      await client.vendorShipment.update({
        where: { id: record.id },
        data: { shipmentId, status: shipmentStatus, shipmentCreatedAt: new Date() },
      })
    }, { beforeProviderCall })
    await client.vendorShipment.update({
      where: { id: record.id },
      data: {
        status: shipment.shipmentStatus,
        courierId: shipment.courierId || null,
        courierName: shipment.courierName,
        trackingNumber: shipment.awbCode,
        trackingUrl: shipment.trackingUrl,
        shipmentError: null,
      },
    })
    if (shipment.shipmentStatus) {
      await client.vendorShipmentTrackingEvent.createMany({
        data: [{
          shipmentId: record.id,
          provider: 'shiprocket',
          eventKey: `shiprocket:${record.id}:${shipment.shipmentStatus}`,
          status: shipment.shipmentStatus,
          occurredAt: new Date(),
        }],
        skipDuplicates: true,
      })
    }
    return true
  } catch (error) {
    if (error?.code === 'OUTBOX_LEASE_UNCERTAIN') throw error
    const current = await client.vendorShipment.findUnique({
      where: { id: record.id },
      select: { shipmentId: true },
    })
    await client.vendorShipment.update({
      where: { id: record.id },
      data: {
        status: current?.shipmentId ? 'created' : 'failed',
        shipmentError: error.message || 'Shipment creation failed.',
      },
    })
    throw error
  }
}

export async function createOrderShipment(orderId, {
  client = prisma,
  beforeProviderCall,
  dispatchNotifications = dispatchOrderNotifications,
} = {}) {
  let order = await client.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      cancellationRequest: true,
      vendorOrders: { include: { items: true } },
    },
  })
  if (!order
    || (order.courierMethod !== 'manual' && !shippingAvailable())
    || (order.courierMethod !== 'manual' && shippingMode() === 'shiprocket' && order.paymentMethod === 'cod' && !createCodShipmentEnabled())
    || (order.paymentMethod === 'online' && order.paymentStatus !== 'paid')
    || order.status === 'cancelled'
    || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed', 'cancelled'].includes(order.cancellationRequest?.status)) return
  if (order.shipmentId) return
  if (order.courierMethod === 'manual') {
    if (order.vendorOrders?.length) {
      for (const vendorOrder of order.vendorOrders) {
        const shipment = await client.vendorShipment.upsert({
          where: { vendorOrderId: vendorOrder.id },
          create: {
            vendorOrderId: vendorOrder.id,
            orderId: order.id,
            vendorId: vendorOrder.vendorId,
            method: 'manual',
            status: 'pending_dispatch',
          },
          update: {},
        })
        if (shipment.method !== 'manual') {
          throw shippingError('The vendor shipment method does not match the confirmed checkout method.', 409)
        }
      }
    }
    await client.order.updateMany({
      where: { id: order.id, status: { not: 'cancelled' } },
      data: { shipmentStatus: 'pending_dispatch', shipmentError: null },
    })
    return
  }
  if (order.courierMethod === 'shiprocket' && order.vendorOrders?.length) {
    let createdAny = false
    let succeededCount = 0
    const failedErrors = []
    for (const vendorOrder of order.vendorOrders) {
      try {
        const created = await createVendorShipment(order, vendorOrder, { client, beforeProviderCall })
        createdAny = created || createdAny
        succeededCount += 1
      } catch (error) {
        if (error?.code === 'OUTBOX_LEASE_UNCERTAIN') throw error
        console.error('Unable to create vendor shipping shipment.', safeErrorMetadata(error))
        failedErrors.push(error)
      }
    }
    if (failedErrors.length > 0) {
      const partialSuccess = succeededCount > 0
      const summary = failedErrors[0]?.message || 'Shipment creation failed.'
      await client.order.updateMany({
        where: { id: order.id, status: { not: 'cancelled' } },
        data: {
          shipmentStatus: partialSuccess ? 'partially_created' : 'failed',
          ...(partialSuccess ? { shipmentCreatedAt: new Date() } : {}),
          shipmentError: partialSuccess
            ? `${failedErrors.length} of ${order.vendorOrders.length} vendor shipment(s) failed: ${summary}`
            : summary,
        },
      })
      return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
    }
    await client.order.updateMany({
      where: { id: order.id, status: { not: 'cancelled' } },
      data: { shipmentStatus: 'created', shipmentCreatedAt: new Date(), shipmentError: null },
    })
    if (!createdAny) return
    try {
      await beforeProviderCall?.()
      const notifications = await dispatchNotifications(
        { orderId: order.id, event: 'shipment' },
        { beforeSideEffect: beforeProviderCall },
      )
      if (notifications.email?.outcome === PROVIDER_OUTCOMES.UNKNOWN) {
        return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
      }
    } catch (error) {
      if (error?.code === 'OUTBOX_LEASE_UNCERTAIN') throw error
      console.error('Shipment created but shipment notification failed.', safeErrorMetadata(error))
      return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
    }
    return
  }
  const claim = await client.order.updateMany({
    where: {
      id: order.id,
      status: { not: 'cancelled' },
      shipmentId: null,
      OR: [
        { shipmentStatus: null },
        { shipmentStatus: 'failed' },
        { shipmentStatus: 'creating', updatedAt: { lt: new Date(Date.now() - 15 * 60 * 1000) } },
      ],
    },
    data: { shipmentStatus: 'creating', shipmentError: null },
  })
  if (!claim.count) return
  order = await client.order.findUnique({
    where: { id: order.id },
    include: { items: true, cancellationRequest: true },
  })
  if (!order || order.status === 'cancelled') return
  if (['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed', 'cancelled'].includes(order.cancellationRequest?.status)) {
    await client.order.updateMany({
      where: { id: order.id, shipmentId: null, shipmentStatus: 'creating', status: { not: 'cancelled' } },
      data: { shipmentStatus: null },
    })
    return
  }
  let shipment
  try {
    shipment = await createShipment(order, async ({ shipmentId, shipmentStatus }) => {
      await client.order.updateMany({
        where: { id: order.id, status: { not: 'cancelled' } },
        data: { shipmentId, shipmentStatus, shipmentCreatedAt: new Date() },
      })
    }, { beforeProviderCall })
  } catch (error) {
    if (error?.code === 'OUTBOX_LEASE_UNCERTAIN') throw error
    console.error('Unable to create shipping shipment.', safeErrorMetadata(error))
    const current = await client.order.findUnique({ where: { id: order.id }, select: { shipmentId: true } })
    await client.order.updateMany({
      where: { id: order.id, status: { not: 'cancelled' } },
      data: {
        shipmentStatus: current?.shipmentId ? 'created' : 'failed',
        shipmentError: error.message || 'Shipment creation failed.',
      },
    })
    return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
  }
  if (shipment.enabled) {
    const updated = await client.order.updateMany({
      where: { id: order.id, status: { not: 'cancelled' } },
      data: {
        courierId: shipment.courierId || order.courierId || null,
        awbCode: shipment.awbCode,
        courierName: shipment.courierName,
        trackingUrl: shipment.trackingUrl,
        shipmentStatus: shipment.shipmentStatus,
        shipmentError: null,
      },
    })
    if (updated?.count === 0) return
    if (shippingMode() === 'mock') {
      await appendMockTrackingEvent(order.id, shipment.shipmentStatus)
    }
    try {
      await beforeProviderCall?.()
      const notifications = await dispatchNotifications(
        { orderId: order.id, event: 'shipment' },
        { beforeSideEffect: beforeProviderCall },
      )
      if (notifications.email?.outcome === PROVIDER_OUTCOMES.UNKNOWN) {
        return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
      }
    } catch (error) {
      if (error?.code === 'OUTBOX_LEASE_UNCERTAIN') throw error
      console.error('Shipment created but shipment notification failed.', safeErrorMetadata(error))
      return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
    }
  }
}

export async function appendMockTrackingEvent(orderId, status) {
  const eventId = `${orderId}:${randomUUID()}`
  await prisma.webhookEvent.create({
    data: { provider: 'mock-shipping', eventId, eventType: String(status).slice(0, 100) },
  })
}

export async function setMockShipmentStatus(orderId, status) {
  if (shippingMode() !== 'mock' || !mockShippingAllowed()) {
    throw shippingError('Shipment simulation is unavailable.', 404)
  }
  const statusMap = {
    in_transit: { shipmentStatus: 'in_transit', orderStatus: 'shipped', location: 'In transit' },
    out_for_delivery: { shipmentStatus: 'out_for_delivery', orderStatus: 'shipped', location: 'Local delivery hub' },
    delivered: { shipmentStatus: 'delivered', orderStatus: 'delivered', location: 'Delivery address' },
    failed: { shipmentStatus: 'failed', location: 'Courier hub' },
  }
  const next = statusMap[status]
  if (!next) throw shippingError('The requested shipment status is invalid.', 400)
  const current = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      paymentStatus: true,
      shipmentStatus: true,
      shippedAt: true,
      deliveredAt: true,
      cancellationRequest: { select: { status: true } },
      returnRequest: { select: { status: true } },
      refundReviews: { select: { status: true } },
    },
  })
  if (!current || current.status === 'cancelled'
    || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(current.cancellationRequest?.status)) {
    throw shippingError('Shipment status cannot advance while an order cancellation is being reviewed.', 409)
  }
  if (current?.shipmentStatus === next.shipmentStatus) {
    if (status === 'delivered') await synchronizeVendorOrderDelivery(prisma, current)
    await dispatchOrderNotifications({
      orderId,
      event: status === 'delivered' ? 'delivery' : 'shipment',
    })
    return current
  }
  const orderStatus = next.orderStatus
    ? nextOrderStatusFromShipmentEvent(current.status, next.shipmentStatus)
    : null
  const order = await prisma.order.update({
    where: { id: orderId },
    data: {
      shipmentStatus: next.shipmentStatus,
      ...(orderStatus ? { status: orderStatus } : {}),
      ...(orderStatus === 'shipped' && !current.shippedAt ? { shippedAt: new Date() } : {}),
      ...(orderStatus === 'delivered' && !current.deliveredAt ? { deliveredAt: new Date() } : {}),
      shipmentError: status === 'failed' ? 'The courier could not complete delivery.' : null,
    },
  })
  if (status === 'delivered' && order.status === 'delivered') {
    await synchronizeVendorOrderDelivery(prisma, { ...current, ...order })
  }
  await appendMockTrackingEvent(order.id, next.shipmentStatus)
  await dispatchOrderNotifications({
    orderId: order.id,
    event: status === 'delivered' ? 'delivery' : 'shipment',
  })
  return order
}
