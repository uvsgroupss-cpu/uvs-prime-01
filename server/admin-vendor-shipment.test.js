import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminVendorShipmentController } from './controllers/admin-vendor-shipment.controller.js'

function responseStub() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    },
  }
}

function createShipmentClient(method = 'manual') {
  const shipment = {
    id: 'shipment-1',
    vendorOrderId: 'vendor-order-1',
    orderId: 'order-1',
    vendorId: 'vendor-1',
    method,
    status: 'pending_dispatch',
    courierName: null,
    trackingNumber: null,
    trackingUrl: null,
    dispatchDate: null,
    deliveredAt: null,
    deliveredAtSource: null,
    deliveryProviderEventId: null,
    updatedAt: new Date('2026-11-30T00:00:00.000Z'),
    vendorOrder: {
      id: 'vendor-order-1',
      orderId: 'order-1',
      vendorId: 'vendor-1',
      status: 'PROCESSING',
      vendor: { displayName: 'Test Vendor' },
      order: {
        id: 'order-1',
        orderNumber: 'UVS-ORDER-1',
        status: 'processing',
        shippedAt: null,
        shippingAddress: { city: 'Chennai', state: 'Tamil Nadu' },
        user: { name: 'Test Customer' },
        cancellationRequest: null,
      },
    },
  }
  const events = []
  const client = {
    vendorShipment: {
      findUnique: async () => ({ ...shipment }),
      updateMany: async ({ where, data }) => {
        if (where.updatedAt !== shipment.updatedAt) return { count: 0 }
        Object.assign(shipment, data, { updatedAt: new Date() })
        return { count: 1 }
      },
      findMany: async () => [shipment],
    },
    vendorShipmentTrackingEvent: {
      create: async ({ data }) => { events.push(data); return data },
    },
    vendorOrder: {
      updateMany: async ({ data }) => { Object.assign(shipment.vendorOrder, data); return { count: 1 } },
    },
    order: {
      findUnique: async () => ({
        id: 'order-1',
        status: shipment.vendorOrder.order.status,
        shippedAt: shipment.vendorOrder.order.shippedAt,
        deliveredAt: null,
      }),
      updateMany: async ({ data }) => { Object.assign(shipment.vendorOrder.order, data); return { count: 1 } },
    },
    $transaction: async (callback) => callback(client),
  }
  return { client, shipment, events }
}

test('Admin records independent Manual Courier dispatch and delivery confirmation idempotently', async () => {
  const { client, shipment, events } = createShipmentClient()
  const controller = createAdminVendorShipmentController({ prisma: client })
  const dispatched = responseStub()
  await controller.update({
    params: { id: shipment.id },
    body: {
      status: 'in_transit',
      courierName: 'Example Courier',
      trackingNumber: 'TRACK-001',
      trackingUrl: 'https://carrier.example.test/track/TRACK-001',
      dispatchDate: '2026-11-30',
    },
  }, dispatched)
  assert.equal(dispatched.statusCode, 200)
  assert.equal(shipment.status, 'in_transit')
  assert.equal(shipment.courierName, 'Example Courier')
  assert.equal(shipment.trackingNumber, 'TRACK-001')
  assert.equal(shipment.vendorOrder.order.status, 'shipped')

  const delivered = responseStub()
  await controller.update({
    params: { id: shipment.id },
    body: { status: 'delivered', deliveryConfirmed: true },
  }, delivered)
  assert.equal(delivered.statusCode, 200)
  assert.equal(shipment.status, 'delivered')
  assert.equal(shipment.deliveredAtSource, 'ADMIN_CONFIRMED')
  assert.equal(shipment.vendorOrder.status, 'DELIVERED')
  assert.equal(shipment.vendorOrder.order.status, 'delivered')
  assert.equal(events.length, 2)

  await controller.update({
    params: { id: shipment.id },
    body: { status: 'delivered', deliveryConfirmed: true },
  }, responseStub())
  assert.equal(events.length, 2)
})

test('Manual Courier delivery requires explicit confirmation and Shiprocket is webhook-controlled', async () => {
  const manual = createShipmentClient()
  const controller = createAdminVendorShipmentController({ prisma: manual.client })
  await assert.rejects(controller.update({
    params: { id: manual.shipment.id },
    body: { status: 'delivered', courierName: 'Carrier', trackingNumber: 'TRACK-001' },
  }, responseStub()), { status: 400 })

  const shiprocket = createShipmentClient('shiprocket')
  await assert.rejects(createAdminVendorShipmentController({ prisma: shiprocket.client }).update({
    params: { id: shiprocket.shipment.id },
    body: { status: 'in_transit' },
  }, responseStub()), { status: 409 })
})
