import { Router } from 'express'

export function createAdminProductTaxonomyRouter({ handlers }) {
  const router = Router()
  router.get('/attributes', handlers['GET /attributes'])
  router.post('/attributes', handlers['POST /attributes'])
  router.patch('/attributes/:idOrSlug', handlers['PATCH /attributes/:idOrSlug'])
  router.delete('/attributes/:idOrSlug', handlers['DELETE /attributes/:idOrSlug'])
  router.get('/attributes/:idOrSlug/terms', handlers['GET /attributes/:idOrSlug/terms'])
  router.post('/attributes/:idOrSlug/terms', handlers['POST /attributes/:idOrSlug/terms'])
  router.patch('/attributes/:idOrSlug/terms/reorder', handlers['PATCH /attributes/:idOrSlug/terms/reorder'])
  router.post('/attributes/:idOrSlug/terms/bulk-delete', handlers['POST /attributes/:idOrSlug/terms/bulk-delete'])
  router.patch('/attributes/:idOrSlug/terms/:termId', handlers['PATCH /attributes/:idOrSlug/terms/:termId'])
  router.delete('/attributes/:idOrSlug/terms/:termId', handlers['DELETE /attributes/:idOrSlug/terms/:termId'])
  router.get('/product-attributes', handlers['GET /product-attributes'])
  router.post('/product-attributes', handlers['POST /product-attributes'])
  router.patch('/product-attributes/:id', handlers['PATCH /product-attributes/:id'])
  router.delete('/product-attributes/:id', handlers['DELETE /product-attributes/:id'])
  router.get('/product-taxonomies/:kind', handlers['GET /product-taxonomies/:kind'])
  router.post('/product-taxonomies/:kind', handlers['POST /product-taxonomies/:kind'])
  router.patch('/product-taxonomies/:kind/:id', handlers['PATCH /product-taxonomies/:kind/:id'])
  router.delete('/product-taxonomies/:kind/:id', handlers['DELETE /product-taxonomies/:kind/:id'])
  router.get('/brands', handlers['GET /brands'])
  router.post('/brands', handlers['POST /brands'])
  router.patch('/brands/:id', handlers['PATCH /brands/:id'])
  router.delete('/brands/:id', handlers['DELETE /brands/:id'])
  router.get('/tags', handlers['GET /tags'])
  router.post('/tags', handlers['POST /tags'])
  router.patch('/tags/:id', handlers['PATCH /tags/:id'])
  router.delete('/tags/:id', handlers['DELETE /tags/:id'])

  return router
}
