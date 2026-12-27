import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canFulfillCapturedPayment,
  cancellationEligibility,
  createCancellationRequest,
  createManualRefundReview,
  createReturnRequest,
  decideReturn,
  resolveReturnPolicySnapshot,
  returnEligibility,
} from './order-lifecycle.js'

test('capture fulfilment is limited to eligible order states and resolved cancellation requests', () => {
  for (const status of ['pending', 'confirmed']) {
    assert.equal(canFulfillCapturedPayment({ status, cancellationRequest: null }), true)
    assert.equal(canFulfillCapturedPayment({ status, cancellationRequest: { status: 'rejected' } }), true)
  }
  for (const status of ['processing', 'shipped', 'delivered', 'cancelled']) {
    assert.equal(canFulfillCapturedPayment({ status, cancellationRequest: null }), false)
  }
  for (const requestStatus of ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed', 'cancelled']) {
    assert.equal(canFulfillCapturedPayment({
      status: 'confirmed',
      cancellationRequest: { status: requestStatus },
    }), false)
  }
})

test('return policy snapshots prefer each variant field and fall back per field', () => {
  assert.deepEqual(
    resolveReturnPolicySnapshot(
      { returnPolicy: '7_days_return', isReturnable: true },
      { returnPolicy: '2_days_return' },
    ),
    {
      returnPolicy: '2_days_return',
      isReturnable: true,
      returnPolicySource: 'variant',
      isReturnableSource: 'product',
    },
  )
})

test('return requests are accepted only before the exact 48-hour deadline', () => {
  const deliveredAt = new Date('2026-10-01T10:00:00.000Z')
  const item = { returnPolicySnapshot: { returnPolicy: '7_days_return', isReturnable: true } }
  assert.equal(returnEligibility([item], deliveredAt, new Date('2026-10-03T09:59:59.999Z')).status, 'eligible')
  assert.equal(returnEligibility([item], deliveredAt, new Date('2026-10-03T10:00:00.000Z')).status, 'expired')
})

test('missing policy or delivery evidence requires review rather than assuming eligibility', () => {
  const now = new Date('2026-10-02T10:00:00.000Z')
  const deliveredAt = new Date('2026-10-01T10:00:00.000Z')
  assert.equal(returnEligibility([{ returnPolicySnapshot: null }], deliveredAt, now).status, 'review_required')
  assert.equal(returnEligibility([{ returnPolicySnapshot: { returnPolicy: '7_days_return', isReturnable: true } }], null, now).status, 'review_required')
})

test('cancellation is unavailable after shipment evidence or a terminal order status', () => {
  assert.equal(cancellationEligibility({ status: 'confirmed', shipmentStatus: 'created' }), true)
  assert.equal(cancellationEligibility({ status: 'confirmed', shipmentStatus: 'in_transit' }), false)
  assert.equal(cancellationEligibility({ status: 'shipped' }), false)
  assert.equal(cancellationEligibility({ status: 'confirmed', shippedAt: new Date() }), false)
})

test('cancellation lookup is scoped to the authenticated customer and duplicate requests are rejected', async () => {
  let created = 0
  const tx = {
    $queryRaw: async () => [],
    order: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, { id: 'order-1', userId: 'customer-1' })
        return { id: 'order-1', userId: 'customer-1', status: 'confirmed', cancellationRequest: { id: 'request-1' } }
      },
    },
    orderCancellationRequest: { create: async () => { created += 1 } },
    orderLifecycleEvent: { create: async () => {} },
  }
  await assert.rejects(
    createCancellationRequest(tx, { orderId: 'order-1', customerId: 'customer-1', reason: 'Changed my mind' }),
    (error) => error.status === 409,
  )
  assert.equal(created, 0)
})

test('return service rejects a request at the exact deadline before creating records', async () => {
  let created = 0
  const deliveredAt = new Date('2026-10-01T10:00:00.000Z')
  const tx = {
    $queryRaw: async () => [],
    order: {
      findFirst: async () => ({
        id: 'order-1',
        userId: 'customer-1',
        status: 'delivered',
        deliveredAt,
        subtotal: 100,
        discount: 0,
        total: 100,
        returnRequest: null,
        items: [{
          id: 'item-1',
          quantity: 1,
          returnPolicySnapshot: { returnPolicy: '7_days_return', isReturnable: true },
        }],
      }),
    },
    returnRequest: { create: async () => { created += 1 } },
    orderLifecycleEvent: { create: async () => {} },
  }
  await assert.rejects(createReturnRequest(tx, {
    orderId: 'order-1',
    customerId: 'customer-1',
    reason: 'Item is not suitable',
    items: [{ orderItemId: 'item-1', quantity: 1 }],
    now: new Date('2026-10-03T10:00:00.000Z'),
  }), (error) => error.status === 409)
  assert.equal(created, 0)
})

test('a return request blocks payout eligibility until rejection', async () => {
  const deliveredAt = new Date('2026-10-01T10:00:00.000Z')
  const order = {
    id: 'order-1',
    userId: 'customer-1',
    status: 'delivered',
    paymentStatus: 'paid',
    deliveredAt,
    deliveredAtSource: 'SHIPROCKET_WEBHOOK',
    deliveryProviderEventId: 'shiprocket-delivery-event',
    subtotal: 100,
    discount: 0,
    total: 100,
    returnRequest: null,
    items: [{
      id: 'item-1',
      quantity: 1,
      returnPolicySnapshot: { returnPolicy: '7_days_return', isReturnable: true },
    }],
  }
  const payoutUpdates = []
  const tx = {
    $queryRaw: async () => [],
    order: {
      findFirst: async () => order,
      findUnique: async () => ({ ...order, returnRequest: { id: 'return-1', status: 'requested', items: [] } }),
    },
    returnRequest: {
      create: async ({ data }) => ({ id: 'return-1', status: 'requested', ...data }),
      update: async ({ data }) => ({ id: 'return-1', status: 'rejected', ...data }),
    },
    vendorOrder: {
      findMany: async () => [{ payoutPolicyId: 'policy-test' }],
      updateMany: async (args) => { payoutUpdates.push(args); return { count: 1 } },
    },
    vendorPayoutPolicy: {
      findUnique: async () => ({ id: 'policy-test', waitingPeriodHours: 96 }),
    },
    orderLifecycleEvent: { create: async () => {} },
  }

  await createReturnRequest(tx, {
    orderId: order.id,
    customerId: order.userId,
    reason: 'Item is not suitable',
    items: [{ orderItemId: 'item-1', quantity: 1 }],
    now: new Date('2026-10-02T10:00:00.000Z'),
  })
  await decideReturn(tx, {
    orderId: order.id,
    actorId: 'admin-1',
    decision: 'rejected',
    note: 'Return declined',
  })

  assert.equal(payoutUpdates[0].data.payoutEligibleAt, null)
  assert.equal(payoutUpdates[1].data.payoutEligibleAt.toISOString(), '2026-10-05T10:00:00.000Z')
})

test('approving a return records manual refund follow-up without creating a refund', async () => {
  const events = []
  const request = { id: 'return-1', status: 'requested', eligibility: 'eligible', items: [] }
  const tx = {
    $queryRaw: async () => [],
    order: {
      findUnique: async () => ({ id: 'order-1', returnRequest: request }),
    },
    returnRequest: {
      update: async ({ data }) => ({ ...request, ...data }),
    },
    orderLifecycleEvent: {
      create: async ({ data }) => { events.push(data.eventType) },
    },
  }
  const result = await decideReturn(tx, {
    orderId: 'order-1',
    actorId: 'admin-1',
    decision: 'approved',
    note: '',
  })
  assert.equal(result.request.status, 'approved')
  assert.deepEqual(events, ['return_approved_requires_refund_review', 'return_approved'])
})

test('manual refund review uses a captured online attempt without requiring duplicate manual evidence', async () => {
  let createdReview
  const attempt = {
    id: 'attempt-1',
    orderId: 'order-1',
    gatewayPaymentId: 'payment-1',
    status: 'paid',
    amount: 10000,
    currency: 'INR',
  }
  const tx = {
    $queryRaw: async () => [],
    order: {
      findUnique: async () => ({
        id: 'order-1',
        userId: 'customer-1',
        paymentMethod: 'online',
        paymentStatus: 'paid',
        razorpayPaymentId: 'payment-1',
        cancellationRequest: null,
        returnRequest: { id: 'return-1', status: 'approved' },
        refundReviews: [],
      }),
    },
    paymentAttempt: {
      findFirst: async ({ select }) => select ? { id: attempt.id } : attempt,
    },
    refundReview: {
      aggregate: async () => ({ _sum: { requestedAmount: null } }),
      create: async ({ data }) => {
        createdReview = data
        return data
      },
    },
    orderLifecycleEvent: { create: async () => {} },
  }
  await createManualRefundReview(tx, {
    orderId: 'order-1',
    actorId: 'admin-1',
    amount: 40,
    reason: 'Approved return refund',
  })
  assert.equal(createdReview.requestedAmount, 40)
  assert.equal(createdReview.verifiedRefundableBalance, 100)
  assert.equal(createdReview.paymentAttemptId, 'attempt-1')
  assert.equal(createdReview.verificationReference, undefined)
})
