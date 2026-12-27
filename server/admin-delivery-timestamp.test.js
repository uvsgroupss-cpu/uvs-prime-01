import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminRemainingController } from './controllers/admin-remaining.controller.js'

test('admin shipment updates cannot claim delivery or create payout eligibility', async () => {
  let orderRead = false
  let orderWrite = false
  const prisma = {
    order: {
      async findUnique() {
        orderRead = true
        return null
      },
      async updateMany() {
        orderWrite = true
        return { count: 1 }
      },
    },
  }
  const handler = createAdminRemainingController({ prisma })['PATCH /orders/:id/shipping']
  let nextError

  await handler(
    { params: { id: 'order-a' }, body: { shipmentStatus: 'delivered' } },
    {},
    (error) => { nextError = error },
  )

  assert.equal(nextError.status, 409)
  assert.match(nextError.message, /Explicit delivery confirmation/)
  assert.equal(orderRead, false)
  assert.equal(orderWrite, false)
})

test('Shiprocket delivery cannot be confirmed manually', async () => {
  let writes = 0
  const prisma = { order: {
    findUnique: async () => ({ id: 'order-a', courierMethod: 'shiprocket' }),
    updateMany: async () => { writes++; return { count: 1 } },
  } }
  const handler = createAdminRemainingController({ prisma })['PATCH /orders/:id/shipping']
  let error
  await handler({ params: { id: 'order-a' }, body: {
    shipmentStatus: 'delivered', deliveryConfirmed: true,
  } }, {}, (e) => { error = e })
  assert.equal(error.status, 409)
  assert.match(error.message, /Shiprocket.*webhook/)
  assert.equal(writes, 0)
})
