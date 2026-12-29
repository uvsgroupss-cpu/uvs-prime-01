import assert from 'node:assert/strict'
import test from 'node:test'
import { recordStockMovement, reserveOrderItemStock, setStockLevel } from './product-inventory.js'

function createLedger({ stock = 5, variantStock = 0 } = {}) {
  const state = {
    product: { id: 'product-1', stock, isActive: true, status: 'published', productType: variantStock ? 'variable' : 'simple' },
    variant: { id: 'variant-1', productId: 'product-1', stock: variantStock, isActive: true },
    movements: new Map(),
  }
  const tx = {
    stockMovement: {
      findUnique: async ({ where }) => state.movements.get(where.idempotencyKey) || null,
      create: async ({ data }) => {
        if (state.movements.has(data.idempotencyKey)) {
          throw Object.assign(new Error('Unique key conflict'), { code: 'P2002' })
        }
        const movement = { id: `movement-${state.movements.size + 1}`, ...data, createdAt: new Date() }
        state.movements.set(data.idempotencyKey, movement)
        return movement
      },
      findMany: async () => [...state.movements.values()],
      count: async () => state.movements.size,
    },
    product: {
      findUnique: async () => ({ stock: state.product.stock }),
      updateMany: async ({ where, data }) => {
        if (where.id !== state.product.id || where.stock !== state.product.stock) return { count: 0 }
        state.product.stock = data.stock
        return { count: 1 }
      },
      update: async ({ data }) => { state.product.stock = data.stock; return state.product },
    },
    productVariant: {
      findFirst: async ({ where }) => where.id === state.variant.id && where.productId === state.variant.productId
        ? { stock: state.variant.stock }
        : null,
      updateMany: async ({ where, data }) => {
        if (where.id !== state.variant.id || where.productId !== state.variant.productId || where.stock !== state.variant.stock) return { count: 0 }
        if (where.isActive && !state.variant.isActive) return { count: 0 }
        state.variant.stock = data.stock
        return { count: 1 }
      },
      aggregate: async () => ({ _sum: { stock: state.variant.stock } }),
    },
  }
  return { state, tx }
}

test('stock movements record before, signed delta, and after for a simple product', async () => {
  const { state, tx } = createLedger({ stock: 5 })
  const result = await recordStockMovement(tx, {
    productId: 'product-1',
    quantityDelta: 3,
    reason: 'manual_adjustment',
    idempotencyKey: 'admin:adjustment:1',
    actorId: 'admin-1',
    note: 'Received counted stock',
  })

  assert.equal(state.product.stock, 8)
  assert.equal(result.movement.quantityBefore, 5)
  assert.equal(result.movement.quantityDelta, 3)
  assert.equal(result.movement.quantityAfter, 8)
  assert.equal(result.movement.actorId, 'admin-1')
})

test('variant stock is updated and recorded while simple product stock uses the same service', async () => {
  const { state, tx } = createLedger({ stock: 2, variantStock: 4 })
  const result = await recordStockMovement(tx, {
    productId: 'product-1',
    variantId: 'variant-1',
    quantityDelta: -2,
    reason: 'order_reservation',
    idempotencyKey: 'reservation:r1:item:i1:reserve',
    orderId: 'order-1',
    orderItemId: 'item-1',
  })

  assert.equal(state.variant.stock, 2)
  assert.equal(state.product.stock, 2)
  assert.equal(result.movement.quantityBefore, 4)
  assert.equal(result.movement.quantityAfter, 2)
})

test('insufficient stock is rejected without a movement or stock change', async () => {
  const { state, tx } = createLedger({ stock: 1 })
  const reserved = await reserveOrderItemStock(tx, {
    id: 'item-1',
    orderId: 'order-1',
    productId: 'product-1',
    quantity: 2,
  }, { reservationId: 'reservation-1' })

  assert.equal(reserved, false)
  assert.equal(state.product.stock, 1)
  assert.equal(state.movements.size, 0)
})

test('replayed idempotency key does not apply the stock change twice', async () => {
  const { state, tx } = createLedger({ stock: 5 })
  const input = {
    productId: 'product-1',
    quantityDelta: -2,
    reason: 'order_reservation',
    idempotencyKey: 'reservation:r1:item:i1:reserve',
    orderId: 'order-1',
    orderItemId: 'item-1',
  }
  await recordStockMovement(tx, input)
  const replay = await recordStockMovement(tx, input)

  assert.equal(replay.duplicate, true)
  assert.equal(state.product.stock, 3)
  assert.equal(state.movements.size, 1)
})

test('idempotency key reuse for a different movement is rejected', async () => {
  const { tx } = createLedger()
  await recordStockMovement(tx, {
    productId: 'product-1',
    quantityDelta: 1,
    reason: 'manual_adjustment',
    idempotencyKey: 'same-key',
  })

  await assert.rejects(recordStockMovement(tx, {
    productId: 'product-1',
    quantityDelta: 2,
    reason: 'manual_adjustment',
    idempotencyKey: 'same-key',
  }), { status: 409 })
})

test('absolute stock adjustment records the computed delta and replays by key', async () => {
  const { state, tx } = createLedger({ stock: 5 })
  const input = {
    productId: 'product-1',
    quantity: 8,
    reason: 'manual_adjustment',
    idempotencyKey: 'admin:request-1',
  }
  const first = await setStockLevel(tx, input)
  const replay = await setStockLevel(tx, input)

  assert.equal(first.movement.quantityDelta, 3)
  assert.equal(replay.duplicate, true)
  assert.equal(state.product.stock, 8)
  assert.equal(state.movements.size, 1)
})
