import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewPayments } from './review-payments.js'

test('review matches the failed attempt and excludes private fields from output', async () => {
  const rows = await reviewPayments({
    paymentOutboxEvent: { findMany({ where }) {
      assert.equal(where.status, 'unknown')
      return [{
        createdAt: new Date(0), eventType: 'payment_failure_notification', attemptId: 'private',
        paymentAttempt: { providerEnvironment: 'test' },
        order: { id: 'private', paymentStatus: 'failed', vendorOrders: [] },
      }]
    } },
    webhookEvent: { count({ where }) {
      assert.deepEqual(where, { provider: 'customer-email', eventId: 'private:payment_failure:private' })
      return 1
    } },
  }, (order, type, attempt) => [order.id, type, attempt].join(':'))
  assert.deepEqual(rows, [{
    utc: new Date(0).toISOString(), event: 'payment_failure', environment: 'test',
    payment: 'failed', emailClaim: 'present', shipment: 'no ID',
  }])
})

test('mixed vendor bookings require courier review and do not imply an email outcome', async () => {
  const rows = await reviewPayments({
    paymentOutboxEvent: { findMany: () => [{
      createdAt: new Date(0), eventType: 'payment_success_shipment',
      paymentAttempt: { providerEnvironment: 'unclassified' },
      order: { paymentStatus: 'paid', vendorOrders: [
        { shipment: { shipmentId: 'mock_shipment_fixture' } },
        { shipment: { shipmentId: 'courier-fixture' } },
      ] },
    }] },
  })
  assert.equal(rows[0].shipment, 'check courier')
  assert.equal(rows[0].emailClaim, 'unverified')
  assert.equal(rows[0].environment, 'review required')
})
