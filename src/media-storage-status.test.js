import assert from 'node:assert/strict'
import test from 'node:test'
import { getMediaStorageUiState } from './media-storage-status.js'

test('media storage UI disables uploads when durable storage is unavailable', () => {
  assert.deepEqual(getMediaStorageUiState({
    provider: 'unavailable',
    configured: false,
    persistent: false,
    uploadAvailable: false,
    limits: { image: 1024, video: 4096 },
  }), {
    status: 'unavailable',
    uploadAvailable: false,
    limits: { image: 1024, video: 4096 },
  })
})

test('media storage UI keeps development local fallback available with its warning state', () => {
  assert.deepEqual(getMediaStorageUiState({
    provider: 'local',
    configured: true,
    persistent: false,
    uploadAvailable: true,
  }), {
    status: 'local',
    uploadAvailable: true,
    limits: null,
  })
})

test('media storage UI reports Supabase ready only when configured and persistent', () => {
  assert.equal(getMediaStorageUiState({
    provider: 'supabase',
    configured: true,
    persistent: true,
    uploadAvailable: true,
  }).status, 'ready')
  assert.equal(getMediaStorageUiState({
    provider: 'supabase',
    configured: false,
    persistent: false,
    uploadAvailable: true,
  }).uploadAvailable, false)
})
