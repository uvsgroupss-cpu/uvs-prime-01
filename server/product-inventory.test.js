import assert from 'node:assert/strict'
import test from 'node:test'
import {
  recordStockMovement,
  releaseOrderItemStock,
  reserveOrderItemStock,
  syncVariableProductStock,
} from './product-inventory.js'

function inventoryTransaction({ productStock = 5, variantStock = 0 } = {}) {
  const state = {
    product: { id: 'product-1', stock: productStock, isActive: true, status: 'published', productType: variantStock ? 'variable' : 'simple' },
    variant: { id: 'variant-1', productId: 'product-1', stock: variantStock, isActive: true },
    movements: new Map(),
  }
  const tx = {
    stockMovement: {
      findUnique: async ({ where }) => state.movements.get(where.idempotencyKey) || null,
      create: async ({ data }) => {
        const movement = { id: `movement-${state.movements.size + 1}`, ...data }
        state.movements.set(data.idempotencyKey, movement)
        return movement
      },
    },
    product: {
      findUnique: async () => ({ stock: state.product.stock }),
      updateMany: async ({ where, data }) => {
        if (where.stock !== state.product.stock) return { count: 0 }
        state.product.stock = data.stock
        return { count: 1 }
      },
      update: async ({ data }) => { state.product.stock = data.stock },
    },
    productVariant: {
      findFirst: async ({ where }) => where.id === state.variant.id && where.productId === state.variant.productId
        ? { stock: state.variant.stock }
        : null,
      updateMany: async ({ where, data }) => {
        if (where.stock !== state.variant.stock || (where.isActive && !state.variant.isActive)) return { count: 0 }
        state.variant.stock = data.stock
        return { count: 1 }
      },
      aggregate: async () => ({ _sum: { stock: state.variant.stock } }),
    },
  }
  return { state, tx }
}

const orderItem = {
  id: 'item-1',
  orderId: 'order-1',
  productId: 'product-1',
  variantId: 'variant-1',
  quantity: 2,
}

test('variant reservation records the decrement and synchronizes derived parent stock', async () => {
  const { state, tx } = inventoryTransaction({ productStock: 7, variantStock: 6 })
  const reserved = await reserveOrderItemStock(tx, orderItem, { reservationId: 'reservation-1' })

  assert.equal(reserved, true)
  assert.equal(state.variant.stock, 4)
  assert.equal(state.product.stock, 4)
  assert.equal(state.movements.get('reservation:reservation-1:item:item-1:reserve').quantityDelta, -2)
})

test('variant reservation refuses insufficient stock without movement', async () => {
  const { state, tx } = inventoryTransaction({ productStock: 0, variantStock: 1 })
  assert.equal(await reserveOrderItemStock(tx, orderItem, { reservationId: 'reservation-1' }), false)
  assert.equal(state.variant.stock, 1)
  assert.equal(state.movements.size, 0)
})

test('simple product reservation remains conditional and ledger-backed', async () => {
  const { state, tx } = inventoryTransaction({ productStock: 5 })
  const reserved = await reserveOrderItemStock(tx, {
    ...orderItem,
    variantId: null,
    quantity: 1,
  }, { reservationId: 'reservation-1' })

  assert.equal(reserved, true)
  assert.equal(state.product.stock, 4)
  assert.equal(state.movements.get('reservation:reservation-1:item:item-1:reserve').quantityBefore, 5)
})

test('reservation release records a positive delta and restores exact variant stock', async () => {
  const { state, tx } = inventoryTransaction({ productStock: 3, variantStock: 3 })
  await releaseOrderItemStock(tx, orderItem, { reservationId: 'reservation-1' })

  assert.equal(state.variant.stock, 5)
  assert.equal(state.product.stock, 5)
  assert.equal(state.movements.get('reservation:reservation-1:item:item-1:release').quantityDelta, 2)
})

test('ledger rejects negative resulting inventory', async () => {
  const { state, tx } = inventoryTransaction({ productStock: 1 })
  await assert.rejects(recordStockMovement(tx, {
    productId: 'product-1',
    quantityDelta: -2,
    reason: 'order_reservation',
    idempotencyKey: 'oversell',
    orderId: 'order-1',
    orderItemId: 'item-1',
  }), { status: 409 })
  assert.equal(state.product.stock, 1)
  assert.equal(state.movements.size, 0)
})

test('variable parent stock is capped at PostgreSQL integer range', async () => {
  let updated
  await syncVariableProductStock({
    productVariant: { aggregate: async () => ({ _sum: { stock: 2147483650 } }) },
    product: { update: async (query) => { updated = query } },
  }, 'parent')
  assert.equal(updated.data.stock, 2147483647)
})
