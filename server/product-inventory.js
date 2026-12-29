import { randomUUID } from 'node:crypto'

const MAX_STOCK = 2147483647

export function stockIdempotencyKey(request) {
  const provided = request.get('Idempotency-Key')?.trim()
  if (provided && (provided.length < 8 || provided.length > 180)) {
    const error = new Error('Idempotency-Key must contain between 8 and 180 characters.')
    error.status = 400
    throw error
  }
  return provided || randomUUID()
}

function assertStockWritesEnabled() {
  if (process.env.STOCK_WRITES_PAUSED === 'true') {
    const error = new Error('Stock changes are temporarily paused for an inventory ledger operation.')
    error.status = 503
    throw error
  }
}

function conflict(message) {
  const error = new Error(message)
  error.status = 409
  return error
}

function movementMatches(movement, input) {
  return movement.productId === input.productId
    && movement.variantId === (input.variantId || null)
    && movement.quantityDelta === input.quantityDelta
    && movement.reason === input.reason
    && movement.orderId === (input.orderId || null)
    && movement.orderItemId === (input.orderItemId || null)
}

async function findMovement(tx, idempotencyKey) {
  return tx.stockMovement.findUnique({ where: { idempotencyKey } })
}

async function findStock(tx, productId, variantId) {
  if (variantId) {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, productId },
      select: { stock: true },
    })
    return variant?.stock ?? null
  }
  const product = await tx.product.findUnique({ where: { id: productId }, select: { stock: true } })
  return product?.stock ?? null
}

export async function recordStockMovement(tx, input) {
  if (input.reason !== 'opening_balance') assertStockWritesEnabled()
  const previous = await findMovement(tx, input.idempotencyKey)
  if (previous) {
    if (!movementMatches(previous, input)) throw conflict('This idempotency key was already used for a different stock movement.')
    return { movement: previous, duplicate: true }
  }

  const before = await findStock(tx, input.productId, input.variantId)
  if (before === null) {
    const error = new Error(input.variantId ? 'Product variation not found.' : 'Product not found.')
    error.status = 404
    throw error
  }
  const after = before + input.quantityDelta
  if (input.allowInsufficient && after < 0) return { movement: null, duplicate: false }
  if (!Number.isSafeInteger(input.quantityDelta) || !Number.isInteger(input.quantityDelta)
    || before < 0 || after < 0 || after > MAX_STOCK) {
    throw conflict('The stock movement would produce an invalid stock quantity.')
  }
  if (input.reason !== 'opening_balance' && input.quantityDelta === 0) {
    throw conflict('Stock movement quantity must be non-zero.')
  }
  if (input.reason === 'opening_balance' && (before !== 0 || input.quantityDelta < 0)) {
    throw conflict('An opening balance can only initialize a non-negative stock quantity.')
  }

  const stockWhere = input.variantId
    ? { id: input.variantId, productId: input.productId, stock: before, ...(input.guard || {}) }
    : { id: input.productId, stock: before, ...(input.guard || {}) }
  const result = input.variantId
    ? await tx.productVariant.updateMany({ where: stockWhere, data: { stock: after } })
    : await tx.product.updateMany({ where: stockWhere, data: { stock: after } })
  if (result.count !== 1) {
    const concurrentDuplicate = await findMovement(tx, input.idempotencyKey)
    if (concurrentDuplicate && movementMatches(concurrentDuplicate, input)) {
      return { movement: concurrentDuplicate, duplicate: true }
    }
    return { movement: null, duplicate: false }
  }

  const movement = await tx.stockMovement.create({
    data: {
      productId: input.productId,
      variantId: input.variantId || null,
      orderId: input.orderId || null,
      orderItemId: input.orderItemId || null,
      actorId: input.actorId || null,
      quantityBefore: before,
      quantityDelta: input.quantityDelta,
      quantityAfter: after,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      note: input.note || null,
    },
  })
  if (input.variantId) await syncVariableProductStock(tx, input.productId)
  return { movement, duplicate: false }
}

export async function recordOpeningStockBalance(tx, input) {
  if (process.env.STOCK_WRITES_PAUSED !== 'true') {
    throw new Error('Opening stock balances may only be recorded while stock writes are paused.')
  }
  const quantity = await findStock(tx, input.productId, input.variantId)
  if (quantity === null || !Number.isInteger(quantity) || quantity < 0 || quantity > MAX_STOCK) {
    throw conflict('The current stock quantity cannot be used as an opening balance.')
  }
  const idempotencyKey = `opening:${input.productId}:${input.variantId || 'simple'}`
  const prior = await findMovement(tx, idempotencyKey)
  if (prior) {
    if (prior.reason === 'opening_balance' && prior.quantityAfter === quantity) {
      return { movement: prior, duplicate: true }
    }
    throw conflict('An opening balance already exists for this stock record.')
  }
  const movement = await tx.stockMovement.create({
    data: {
      productId: input.productId,
      variantId: input.variantId || null,
      quantityBefore: 0,
      quantityDelta: quantity,
      quantityAfter: quantity,
      reason: 'opening_balance',
      idempotencyKey,
      note: input.note || null,
    },
  })
  return { movement, duplicate: false }
}

export async function setStockLevel(tx, input) {
  assertStockWritesEnabled()
  const previous = await findMovement(tx, input.idempotencyKey)
  if (previous) {
    const matches = previous.productId === input.productId
      && previous.variantId === (input.variantId || null)
      && previous.quantityAfter === input.quantity
      && previous.reason === input.reason
      && previous.orderId === null
      && previous.orderItemId === null
    if (!matches) throw conflict('This idempotency key was already used for a different stock adjustment.')
    return { movement: previous, duplicate: true }
  }
  const before = await findStock(tx, input.productId, input.variantId)
  if (before === null) {
    const error = new Error(input.variantId ? 'Product variation not found.' : 'Product not found.')
    error.status = 404
    throw error
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_STOCK) {
    const error = new Error('Stock must be a whole number between 0 and 2147483647.')
    error.status = 400
    throw error
  }
  if (before === input.quantity) return { movement: null, duplicate: false }
  const result = await recordStockMovement(tx, {
    ...input,
    quantityDelta: input.quantity - before,
    orderId: null,
    orderItemId: null,
  })
  if (!result.movement && !result.duplicate) {
    throw conflict('Stock changed while you were editing it. Refresh and try again.')
  }
  return result
}

export async function syncVariableProductStock(tx, productId) {
  assertStockWritesEnabled()
  const aggregate = await tx.productVariant.aggregate({
    where: { productId, isActive: true },
    _sum: { stock: true },
  })
  await tx.product.update({
    where: { id: productId },
    data: { stock: Math.min(MAX_STOCK, aggregate._sum.stock || 0) },
  })
}

export async function reserveOrderItemStock(tx, item, { reservationId, actorId } = {}) {
  if (!reservationId || !item.orderId || !item.id) {
    throw new Error('A persisted order item and reservation cycle are required to reserve stock.')
  }
  const result = await recordStockMovement(tx, {
    productId: item.productId,
    variantId: item.variantId,
    orderId: item.orderId,
    orderItemId: item.id,
    actorId,
    quantityDelta: -item.quantity,
    reason: 'order_reservation',
    idempotencyKey: `reservation:${reservationId}:item:${item.id}:reserve`,
    allowInsufficient: true,
    guard: item.variantId
      ? {
          isActive: true,
          product: { is: { isActive: true, status: 'published', productType: 'variable' } },
        }
      : { isActive: true, status: 'published', productType: 'simple' },
  })
  return result.duplicate || Boolean(result.movement)
}

export async function releaseOrderItemStock(tx, item, { reservationId, actorId } = {}) {
  if (!reservationId || !item.orderId || !item.id) {
    throw new Error('A persisted order item and reservation cycle are required to release stock.')
  }
  const result = await recordStockMovement(tx, {
    productId: item.productId,
    variantId: item.variantId,
    orderId: item.orderId,
    orderItemId: item.id,
    actorId,
    quantityDelta: item.quantity,
    reason: 'reservation_release',
    idempotencyKey: `reservation:${reservationId}:item:${item.id}:release`,
  })
  if (!result.movement && !result.duplicate) {
    throw conflict('Stock changed while this reservation was being released.')
  }
}
