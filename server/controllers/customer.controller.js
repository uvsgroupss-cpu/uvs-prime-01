import { z } from 'zod'
import { serializeProduct } from './product.controller.js'
import {
  listCustomerNotifications,
  markAllCustomerNotificationsRead,
  markCustomerNotificationRead,
} from '../notifications.js'

const addressInput = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+?[0-9]{10,14}$/),
  line1: z.string().trim().min(3).max(180),
  locality: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  pincode: z.string().trim().regex(/^\d{6}$/),
  landmark: z.string().trim().max(120).optional().nullable(),
  isDefault: z.boolean().optional(),
})

const customerAddressFields = {
  id: true,
  fullName: true,
  phone: true,
  line1: true,
  locality: true,
  city: true,
  state: true,
  pincode: true,
  landmark: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
}

async function lockAddressOwner(tx, userId) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
}

export function createCustomerController({ prisma }) {
  async function updateAddress(request, response, input) {
    const updated = await prisma.$transaction(async (tx) => {
      await lockAddressOwner(tx, request.user.id)
      const owned = await tx.address.findFirst({
        where: { id: request.params.id, userId: request.user.id },
        select: { id: true, isDefault: true },
      })
      if (!owned) return null
      if (input.isDefault === false && owned.isDefault) {
        const error = new Error('Choose another address as default before changing this one.')
        error.status = 400
        throw error
      }
      if (input.isDefault) {
        await tx.address.updateMany({ where: { userId: request.user.id }, data: { isDefault: false } })
      }
      return tx.address.update({ where: { id: owned.id }, data: input, select: customerAddressFields })
    })
    if (!updated) return response.status(404).json({ error: { message: 'Address not found.' } })
    response.json({ data: updated })
  }

  return {
    listNotifications: async (request, response) => {
      response.json({ data: await listCustomerNotifications(prisma, request.user.id) })
    },

    markNotificationRead: async (request, response) => {
      const notificationId = z.string().trim().min(1).max(160).parse(request.params.id)
      const notification = await markCustomerNotificationRead(prisma, request.user.id, notificationId)
      if (!notification) return response.status(404).json({ error: { message: 'Notification not found.' } })
      response.json({ data: notification })
    },

    markAllNotificationsRead: async (request, response) => {
      const updated = await markAllCustomerNotificationsRead(prisma, request.user.id)
      response.json({ data: { updated } })
    },

    listAddresses: async (request, response) => {
      const data = await prisma.address.findMany({
        where: { userId: request.user.id },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        select: customerAddressFields,
      })
      response.json({ data })
    },

    createAddress: async (request, response) => {
      const input = addressInput.strict().parse(request.body)
      const data = await prisma.$transaction(async (tx) => {
        await lockAddressOwner(tx, request.user.id)
        if (input.isDefault) await tx.address.updateMany({ where: { userId: request.user.id }, data: { isDefault: false } })
        const addressCount = await tx.address.count({ where: { userId: request.user.id } })
        return tx.address.create({
          data: { ...input, isDefault: Boolean(input.isDefault) || addressCount === 0, userId: request.user.id },
          select: customerAddressFields,
        })
      })
      response.status(201).json({ data })
    },

    patchAddress: async (request, response) => {
      const input = addressInput.partial().strict().refine((value) => Object.keys(value).length > 0).parse(request.body)
      await updateAddress(request, response, input)
    },

    replaceAddress: async (request, response) => {
      const input = addressInput.strict().parse(request.body)
      await updateAddress(request, response, input)
    },

    deleteAddress: async (request, response) => {
      const found = await prisma.$transaction(async (tx) => {
        await lockAddressOwner(tx, request.user.id)
        const address = await tx.address.findFirst({
          where: { id: request.params.id, userId: request.user.id },
          select: { id: true, isDefault: true },
        })
        if (!address) return false
        await tx.address.delete({ where: { id: address.id } })
        if (address.isDefault) {
          const nextDefault = await tx.address.findFirst({
            where: { userId: request.user.id },
            orderBy: { createdAt: 'asc' },
            select: { id: true },
          })
          if (nextDefault) await tx.address.update({ where: { id: nextDefault.id }, data: { isDefault: true } })
        }
        return true
      })
      if (!found) return response.status(404).json({ error: { message: 'Address not found.' } })
      response.status(204).end()
    },

    setDefaultAddress: async (request, response) => {
      const updated = await prisma.$transaction(async (tx) => {
        await lockAddressOwner(tx, request.user.id)
        const owned = await tx.address.findFirst({
          where: { id: request.params.id, userId: request.user.id },
          select: { id: true },
        })
        if (!owned) return null
        await tx.address.updateMany({ where: { userId: request.user.id }, data: { isDefault: false } })
        return tx.address.update({
          where: { id: owned.id },
          data: { isDefault: true },
          select: customerAddressFields,
        })
      })
      if (!updated) return response.status(404).json({ error: { message: 'Address not found.' } })
      response.json({ data: updated })
    },

    listWishlist: async (request, response) => {
      const items = await prisma.wishlistItem.findMany({
        where: { userId: request.user.id, product: { isActive: true } },
        include: { product: { include: { category: true } } },
        orderBy: { createdAt: 'desc' },
      })
      response.json({ data: items.map((item) => serializeProduct(item.product)) })
    },

    getWishlistItem: async (request, response) => {
      const productId = z.string().trim().min(1).max(160).parse(request.params.productId)
      const item = await prisma.wishlistItem.findFirst({
        where: {
          userId: request.user.id,
          product: { isActive: true, OR: [{ id: productId }, { slug: productId }] },
        },
        select: { id: true },
      })
      response.json({ data: { wished: Boolean(item) } })
    },

    addWishlistItem: async (request, response) => {
      const productId = z.string().trim().min(1).max(160).parse(request.params.productId)
      const product = await prisma.product.findFirst({
        where: { OR: [{ id: productId }, { slug: productId }], isActive: true },
        include: { category: true },
      })
      if (!product) return response.status(404).json({ error: { message: 'Product not found.' } })
      await prisma.wishlistItem.upsert({
        where: { userId_productId: { userId: request.user.id, productId: product.id } },
        create: { userId: request.user.id, productId: product.id },
        update: {},
      })
      response.status(201).json({ data: { wished: true, product: serializeProduct(product) } })
    },

    removeWishlistItem: async (request, response) => {
      const productId = z.string().trim().min(1).max(160).parse(request.params.productId)
      await prisma.wishlistItem.deleteMany({
        where: { userId: request.user.id, product: { OR: [{ id: productId }, { slug: productId }] } },
      })
      response.json({ data: { wished: false } })
    },
  }
}
