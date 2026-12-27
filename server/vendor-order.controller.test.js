import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import express from 'express'
import { createVendorOrderController } from './controllers/vendor-order.controller.js'
import { createVendorAuthorization } from './middleware/vendor.js'
import { createVendorOrderRouter } from './routes/vendor-order.routes.js'

function createResponse() {
  return {
    body: null,
    statusCode: 200,
    json(body) {
      this.body = body
      return this
    },
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
  }
}

test('vendor order list scopes the query and count to the authenticated vendor', async () => {
  const order = {
    id: 'vendor-order-a',
    status: 'PROCESSING',
    createdAt: new Date('2026-11-18T12:00:00Z'),
    updatedAt: new Date('2026-11-18T12:00:00Z'),
    order: {
      orderNumber: 'UVS-123',
      createdAt: new Date('2026-11-18T12:00:00Z'),
      status: 'confirmed',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      cancellationRequest: { status: 'shipment_cancellation_pending', shipmentCancellationStatus: 'pending' },
      returnRequest: { status: 'requested', items: [{ id: 'return-item-a' }] },
      refundReviews: [{ source: 'return', status: 'manual_review', createdAt: new Date('2026-11-18T13:00:00Z') }],
    },
    items: [{
      id: 'item-a',
      productName: 'Vendor Lamp',
      productSlug: 'vendor-lamp',
      image: '/lamp.webp',
      sku: null,
      variantAttributes: null,
      unitPrice: '50.00',
      quantity: 2,
      lineTotal: '100.00',
      freeDelivery: true,
    }],
  }
  let selectedOrder
  let selectedItems
  const expectedVendorReturnItems = { orderItem: { is: { vendorId: 'vendor-a' } } }
  const prisma = {
    vendorOrder: {
      async findMany({ where, select }) {
        selectedOrder = select.order.select
        selectedItems = select.items.select
        assert.deepEqual(where, {
          vendorId: 'vendor-a',
          status: 'PROCESSING',
          order: { is: { orderNumber: { contains: 'UVS-123', mode: 'insensitive' } } },
        })
        return [order]
      },
      async count({ where }) {
        assert.deepEqual(where, {
          vendorId: 'vendor-a',
          status: 'PROCESSING',
          order: { is: { orderNumber: { contains: 'UVS-123', mode: 'insensitive' } } },
        })
        return 1
      },
    },
  }
  const response = createResponse()

  await createVendorOrderController({ prisma }).listOrders({
    vendorId: 'vendor-a',
    query: { page: '1', limit: '20', status: 'PROCESSING', q: 'UVS-123' },
  }, response)

  assert.equal(response.body.data.items.length, 1)
  assert.equal(response.body.data.items[0].vendorTotal, 100)
  assert.equal(response.body.data.items[0].itemCount, 2)
  assert.equal(response.body.data.items[0].items[0].freeDelivery, true)
  assert.equal(selectedItems.freeDelivery, true)
  assert.equal(response.body.data.items[0].afterSales.cancellationStatus, 'shipment_cancellation_pending')
  assert.equal(response.body.data.items[0].afterSales.returnStatus, 'requested')
  assert.equal(response.body.data.items[0].afterSales.refunds[0].status, 'manual_review')
  assert.deepEqual(selectedOrder.returnRequest.select.items.where, expectedVendorReturnItems)
  assert.deepEqual(selectedOrder.refundReviews.where, {
    OR: [
      { source: 'cancellation' },
      { source: 'return', returnRequest: { is: { items: { some: expectedVendorReturnItems } } } },
    ],
  })
  assert.equal(response.body.data.pagination.total, 1)
})

test('vendor order after-sales data excludes returns for another vendor', async () => {
  const order = {
    id: 'vendor-order-a',
    status: 'PROCESSING',
    createdAt: new Date('2026-11-18T12:00:00Z'),
    updatedAt: new Date('2026-11-18T12:00:00Z'),
    order: {
      orderNumber: 'UVS-123',
      createdAt: new Date('2026-11-18T12:00:00Z'),
      status: 'confirmed',
      paymentMethod: 'online',
      paymentStatus: 'paid',
      cancellationRequest: null,
      returnRequest: { status: 'approved', items: [] },
      refundReviews: [
        { source: 'return', status: 'refunded', createdAt: new Date('2026-11-18T13:00:00Z') },
        { source: 'cancellation', status: 'manual_review', createdAt: new Date('2026-11-18T12:00:00Z') },
      ],
    },
    items: [],
  }
  const prisma = {
    vendorOrder: {
      async findMany() { return [order] },
      async count() { return 1 },
    },
  }
  const response = createResponse()

  await createVendorOrderController({ prisma }).listOrders({ vendorId: 'vendor-a', query: {} }, response)

  assert.equal(response.body.data.items[0].afterSales.returnStatus, null)
  assert.deepEqual(response.body.data.items[0].afterSales.refunds.map(({ source }) => source), ['cancellation'])
})

test('vendor order detail scopes return and refund status to its own items', async () => {
  const expectedVendorReturnItems = { orderItem: { is: { vendorId: 'vendor-a' } } }
  let selectedOrder
  const controller = createVendorOrderController({
    prisma: {
      vendorOrder: {
        async findFirst({ select }) {
          selectedOrder = select.order.select
          return {
            id: 'vendor-order-a',
            orderId: 'order-a',
            vendorId: 'vendor-a',
            status: 'PROCESSING',
            createdAt: new Date('2026-11-18T12:00:00Z'),
            updatedAt: new Date('2026-11-18T12:00:00Z'),
            order: {
              orderNumber: 'UVS-123',
              createdAt: new Date('2026-11-18T12:00:00Z'),
              status: 'confirmed',
              paymentMethod: 'online',
              paymentStatus: 'paid',
              shippingAddress: null,
              contactPhone: null,
              cancellationRequest: null,
              returnRequest: { status: 'approved', items: [] },
              refundReviews: [{ source: 'return', status: 'refunded', createdAt: new Date('2026-11-18T13:00:00Z') }],
            },
            items: [],
          }
        },
      },
    },
  })
  const response = createResponse()

  await controller.getOrder({ vendorId: 'vendor-a', params: { id: 'vendor-order-a' } }, response)

  assert.equal(response.body.data.afterSales.returnStatus, null)
  assert.deepEqual(response.body.data.afterSales.refunds, [])
  assert.deepEqual(selectedOrder.returnRequest.select.items.where, expectedVendorReturnItems)
  assert.deepEqual(selectedOrder.refundReviews.where.OR[1], {
    source: 'return',
    returnRequest: { is: { items: { some: expectedVendorReturnItems } } },
  })
})

test('vendor order detail scopes by vendor and does not expose another vendor order', async () => {
  let where
  const controller = createVendorOrderController({
    prisma: {
      vendorOrder: {
        async findFirst(query) {
          where = query.where
          return null
        },
      },
    },
  })
  const response = createResponse()

  await controller.getOrder({
    vendorId: 'vendor-a',
    params: { id: 'vendor-order-b' },
  }, response)

  assert.deepEqual(where, { id: 'vendor-order-b', vendorId: 'vendor-a' })
  assert.equal(response.statusCode, 404)
  assert.equal(response.body.error.message, 'Vendor order not found.')
})

test('administrator accounts cannot enter vendor workspaces', async () => {
  let membershipLookup = false
  const authorizeVendor = createVendorAuthorization({
    vendorMembership: {
      async findMany() {
        membershipLookup = true
        return [{ vendorId: 'vendor-a' }]
      },
    },
  })
  let nextError

  await authorizeVendor({ user: { id: 'admin-a', role: 'admin' } }, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.equal(membershipLookup, false)
})

test('vendor order API derives tenant scope and returns only the fulfillment phone needed', async (context) => {
  let membershipActive = true
  const orderQueries = []
  const order = {
    id: 'vendor-order-a',
    orderId: 'order-a',
    vendorId: 'vendor-a',
    status: 'PENDING',
    createdAt: new Date('2026-11-18T12:00:00Z'),
    updatedAt: new Date('2026-11-18T12:00:00Z'),
    order: {
      orderNumber: 'UVS-123',
      createdAt: new Date('2026-11-18T12:00:00Z'),
      status: 'confirmed',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      shippingAddress: {
        fullName: 'Recipient',
        phone: '+911111111111',
        line1: '12 Sample Road',
        city: 'Bengaluru',
      },
      contactPhone: '+922222222222',
      cancellationRequest: null,
    },
    items: [],
  }
  const legacyOrder = {
    ...order,
    id: 'vendor-order-legacy',
    order: {
      ...order.order,
      shippingAddress: { fullName: 'Legacy Recipient', line1: '34 Legacy Road' },
      contactPhone: '+923333333333',
    },
  }
  const orders = new Map([
    [order.id, order],
    [legacyOrder.id, legacyOrder],
  ])
  const prisma = {
    vendorMembership: {
      async findMany({ where, take }) {
        assert.equal(take, 2)
        assert.deepEqual(where, {
          userId: 'user-a',
          role: 'OWNER',
          status: 'ACTIVE',
          revokedAt: null,
          vendor: { is: { status: 'ACTIVE' } },
        })
        return membershipActive ? [{ vendorId: 'vendor-a' }] : []
      },
    },
    vendorOrder: {
      async findFirst({ where }) {
        orderQueries.push(where)
        return where.vendorId === 'vendor-a' ? orders.get(where.id) || null : null
      },
    },
  }
  const app = express()
  app.use('/api/vendor/orders', createVendorOrderRouter({
    prisma,
    authenticate(_request, _response, next) {
      _request.user = { id: 'user-a' }
      next()
    },
    authorizeVendor: createVendorAuthorization(prisma),
  }))
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: { message: error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/vendor/orders`

  const ownOrderResponse = await fetch(`${baseUrl}/vendor-order-a`)
  assert.equal(ownOrderResponse.status, 200)
  const ownOrder = (await ownOrderResponse.json()).data
  assert.equal(ownOrder.shippingAddress.phone, '+911111111111')
  assert.equal('contactPhone' in ownOrder, false)

  const legacyOrderResponse = await fetch(`${baseUrl}/vendor-order-legacy`)
  assert.equal(legacyOrderResponse.status, 200)
  assert.equal((await legacyOrderResponse.json()).data.contactPhone, '+923333333333')

  const otherOrderResponse = await fetch(`${baseUrl}/vendor-order-b`)
  assert.equal(otherOrderResponse.status, 404)
  assert.deepEqual(orderQueries, [
    { id: 'vendor-order-a', vendorId: 'vendor-a' },
    { id: 'vendor-order-legacy', vendorId: 'vendor-a' },
    { id: 'vendor-order-b', vendorId: 'vendor-a' },
  ])

  membershipActive = false
  const revokedResponse = await fetch(`${baseUrl}/vendor-order-a`)
  assert.equal(revokedResponse.status, 403)
  assert.equal(orderQueries.length, 3)
})

test('vendor fulfillment advances only the vendor order status', async () => {
  let updateQuery
  let findCallCount = 0
  const tx = {
    vendorOrder: {
      async findFirst() {
        findCallCount += 1
        if (findCallCount === 1) {
          return {
            id: 'vendor-order-a',
            vendorId: 'vendor-a',
            status: 'PENDING',
            order: { status: 'confirmed', paymentMethod: 'cod', paymentStatus: 'pending' },
          }
        }
        return { id: 'vendor-order-a', status: 'PROCESSING', updatedAt: new Date('2026-11-18T12:01:00Z') }
      },
      async updateMany(query) {
        updateQuery = query
        return { count: 1 }
      },
    },
  }
  const controller = createVendorOrderController({
    prisma: { async $transaction(operation) { return operation(tx) } },
  })
  const response = createResponse()

  await controller.updateStatus({
    vendorId: 'vendor-a',
    params: { id: 'vendor-order-a' },
    body: { status: 'PROCESSING' },
  }, response)

  assert.deepEqual(updateQuery, {
    where: { id: 'vendor-order-a', vendorId: 'vendor-a', status: 'PENDING' },
    data: { status: 'PROCESSING' },
  })
  assert.equal(response.body.data.status, 'PROCESSING')
})

test('vendor fulfillment blocks unpaid online orders without changing status', async () => {
  let updateCalled = false
  const controller = createVendorOrderController({
    prisma: {
      async $transaction(operation) {
        return operation({
          vendorOrder: {
            async findFirst() {
              return {
                id: 'vendor-order-a',
                vendorId: 'vendor-a',
                status: 'PENDING',
                order: { status: 'pending', paymentMethod: 'online', paymentStatus: 'processing' },
              }
            },
            async updateMany() {
              updateCalled = true
              return { count: 1 }
            },
          },
        })
      },
    },
  })

  await assert.rejects(controller.updateStatus({
    vendorId: 'vendor-a',
    params: { id: 'vendor-order-a' },
    body: { status: 'PROCESSING' },
  }, createResponse()), { status: 409 })
  assert.equal(updateCalled, false)
})

test('vendor fulfillment rejects skipping directly from pending to shipped', async () => {
  let updateCalled = false
  const controller = createVendorOrderController({
    prisma: {
      async $transaction(operation) {
        return operation({
          vendorOrder: {
            async findFirst() {
              return {
                id: 'vendor-order-a',
                vendorId: 'vendor-a',
                status: 'PENDING',
                order: { status: 'confirmed', paymentMethod: 'cod', paymentStatus: 'pending' },
              }
            },
            async updateMany() {
              updateCalled = true
              return { count: 1 }
            },
          },
        })
      },
    },
  })

  await assert.rejects(controller.updateStatus({
    vendorId: 'vendor-a',
    params: { id: 'vendor-order-a' },
    body: { status: 'SHIPPED' },
  }, createResponse()), { status: 409 })
  assert.equal(updateCalled, false)
})
