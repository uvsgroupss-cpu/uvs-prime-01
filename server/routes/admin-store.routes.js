import express, { Router } from 'express'
import { createAdminStoreController } from '../controllers/admin-store.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminStoreRouter({ prisma, mediaStorage }) {
  const router = Router()
  const controller = createAdminStoreController({ prisma, mediaStorage })

  router.get('/storefront', asyncRoute(controller.getStorefront))
  router.post('/storefront/hero', asyncRoute(controller.createHeroSlide))
  router.patch('/storefront/hero/:id', asyncRoute(controller.updateHeroSlide))
  router.get('/settings', asyncRoute(controller.getSettings))
  router.get('/site-content', asyncRoute(controller.getSiteContent))
  router.put('/site-content', asyncRoute(controller.updateSiteContent))
  router.get('/settings/brand', asyncRoute(controller.getBrand))
  router.patch('/settings/brand', asyncRoute(controller.updateBrand))
  router.post('/settings/brand/logo', express.raw({
    type: 'application/octet-stream',
    limit: 10 * 1024 * 1024,
  }), asyncRoute(controller.uploadBrandLogo))
  router.patch('/settings', asyncRoute(controller.updateSettings))
  router.get('/shipping/providers', asyncRoute(controller.getShippingProviders))
  router.put('/shipping/providers', asyncRoute(controller.updateShippingProviders))
  router.get('/shipping/policies', asyncRoute(controller.getShippingPolicies))
  router.put('/shipping/policies', asyncRoute(controller.updateShippingPolicies))

  return router
}
