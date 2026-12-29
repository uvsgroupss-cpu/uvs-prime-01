import assert from 'node:assert/strict'
import test from 'node:test'
import { serializeCustomerOrder } from './controllers/order.controller.js'

test('customer order serialization exposes saved return eligibility without exposing the snapshot', () => {
  const order = serializeCustomerOrder({
    id: 'order-1',
    orderNumber: 'UVS-ORDER-1',
    items: [
      {
        id: 'areca-plates',
        returnPolicySnapshot: { returnPolicy: 'none', isReturnable: false },
      },
      {
        id: 'massager',
        returnPolicySnapshot: { returnPolicy: '7_days_return', isReturnable: true },
      },
      {
        id: 'legacy-item',
        returnPolicySnapshot: null,
      },
    ],
    shippingAddress: null,
    returnRequest: null,
    refundReviews: [],
  })

  assert.deepEqual(order.items.map((item) => item.returnPolicyDisposition), [
    'not_returnable',
    'eligible',
    'review_required',
  ])
  assert.equal('returnPolicySnapshot' in order.items[0], false)
})
