import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminCategoryController } from './controllers/admin-category.controller.js'

function response() {
  return {
    json(payload) {
      this.payload = payload
      return this
    },
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
  }
}

function categoryPrisma(existingCategory) {
  const updatedCategory = { ...existingCategory }
  const tx = {
    category: {
      async findUnique() { return existingCategory },
      async findFirst() { return null },
      async update({ data }) {
        Object.assign(updatedCategory, data)
        return updatedCategory
      },
    },
  }
  return {
    tx,
    async $transaction(operation) { return operation(tx) },
  }
}

test('category commission updates notify vendors only when the persisted rate changes', async () => {
  const prisma = categoryPrisma({
    id: 'category-a',
    name: 'Lighting',
    slug: 'lighting',
    parentId: null,
    commissionRate: '10.00',
  })
  const notifications = []
  const controller = createAdminCategoryController({
    prisma,
    async dispatchCommissionNotification(...args) { notifications.push(args) },
  })
  const result = response()

  await controller.updateCategory({
    params: { id: 'category-a' },
    body: { commissionRate: 15.5 },
  }, result)

  assert.equal(result.payload.data.commissionRate, 15.5)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0][0], 'Lighting')
  assert.equal(Number(notifications[0][1]), 15.5)
  assert.equal(notifications[0][2].prisma, prisma)
})

test('category updates with unchanged commission rates do not send notifications', async () => {
  const prisma = categoryPrisma({
    id: 'category-a',
    name: 'Lighting',
    slug: 'lighting',
    parentId: null,
    commissionRate: '10.00',
  })
  let notificationCount = 0
  const controller = createAdminCategoryController({
    prisma,
    async dispatchCommissionNotification() { notificationCount += 1 },
  })

  await controller.updateCategory({
    params: { id: 'category-a' },
    body: { commissionRate: 10 },
  }, response())

  assert.equal(notificationCount, 0)
})

test('category commission rates enforce the tax-safe ceiling and at most two decimals', async () => {
  const prisma = categoryPrisma({
    id: 'category-a',
    name: 'Lighting',
    slug: 'lighting',
    parentId: null,
    commissionRate: '10.00',
  })
  const controller = createAdminCategoryController({
    prisma,
    async dispatchCommissionNotification() {},
  })

  await assert.rejects(controller.updateCategory({
    params: { id: 'category-a' },
    body: { commissionRate: 84.75 },
  }, response()), { name: 'ZodError' })
  await controller.updateCategory({
    params: { id: 'category-a' },
    body: { commissionRate: 84.74 },
  }, response())
  await assert.rejects(controller.updateCategory({
    params: { id: 'category-a' },
    body: { commissionRate: 10.001 },
  }, response()), { name: 'ZodError' })
})
