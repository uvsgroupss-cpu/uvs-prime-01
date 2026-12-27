import assert from 'node:assert/strict'
import test from 'node:test'
import {
  paymentTransaction,
  paymentTransactionStage,
  paymentTransactionTiming,
} from './payment-diagnostics.js'

test('records only the safe stage for P2028 transaction failures', async () => {
  const error = Object.assign(new Error('private database details'), { code: 'P2028' })
  const client = {
    $transaction: async () => { throw error },
  }

  await assert.rejects(paymentTransaction(client, 'payment.order.persist', async () => {}), error)
  assert.equal(paymentTransactionStage(error), 'payment.order.persist')
  assert.equal(Object.keys(error).includes('payment.order.persist'), false)
})

test('records only allowlisted cart transaction timing metadata on P2028 failures', async () => {
  const error = Object.assign(new Error('private transaction details'), { code: 'P2028' })
  const client = {
    $transaction: async () => { throw error },
  }

  await assert.rejects(paymentTransaction(client, 'checkout.cart.add', async () => {}, undefined, [
    { name: 'cart.user-lock', durationMs: 9 },
    { name: 'cart.user@example.test', durationMs: 4 },
    { name: 'cart.item-write', durationMs: 'private' },
  ]), error)

  const timing = paymentTransactionTiming(error)
  assert.ok(Number.isSafeInteger(timing.durationMs))
  assert.deepEqual(timing.stages, [{ name: 'cart.user-lock', durationMs: 9 }])
})

test('does not attach transaction diagnostics to unrelated failures', async () => {
  const error = Object.assign(new Error('private details'), { code: 'P2034' })
  const client = {
    $transaction: async () => { throw error },
  }

  await assert.rejects(paymentTransaction(client, 'payment.intent.create', async () => {}), error)
  assert.equal(paymentTransactionStage(error), 'unclassified')
})

test('records the transaction stage for Prisma connection errors', async () => {
  const error = Object.assign(new Error('private connection detail'), { errorCode: 'P1001' })
  const client = {
    $transaction: async () => { throw error },
  }

  await assert.rejects(paymentTransaction(client, 'checkout.cart.read', async () => {}), error)
  assert.equal(paymentTransactionStage(error), 'checkout.cart.read')
})
