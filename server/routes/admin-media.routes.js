import { Router } from 'express'
import express from 'express'

export function createAdminMediaRouter({ handlers }) {
  const router = Router()
  router.get('/media', handlers['GET /media'])
  router.get('/media/storage', handlers['GET /media/storage'])
  router.post('/media/signed-upload', handlers['POST /media/signed-upload'])
  router.post('/media/upload', express.raw({ type: 'application/octet-stream', limit: 100 * 1024 * 1024 }), handlers['POST /media/upload'])
  router.get('/media/:productId', handlers['GET /media/:productId'])
  router.patch('/media/:productId', handlers['PATCH /media/:productId'])

  return router
}
