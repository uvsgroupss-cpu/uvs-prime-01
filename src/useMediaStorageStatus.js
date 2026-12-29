import { useEffect, useState } from 'react'
import { getAdminMediaStorageStatus } from './api/admin-products.api'
import { getMediaStorageUiState } from './media-storage-status.js'

let storageStatusRequest

function loadMediaStorageStatus() {
  if (!storageStatusRequest) {
    storageStatusRequest = getAdminMediaStorageStatus().catch((error) => {
      storageStatusRequest = null
      throw error
    })
  }
  return storageStatusRequest
}

export function useMediaStorageStatus() {
  const [readiness, setReadiness] = useState({ status: 'loading', uploadAvailable: false, limits: null })

  useEffect(() => {
    let active = true
    loadMediaStorageStatus()
      .then((result) => {
        if (active) setReadiness(getMediaStorageUiState(result))
      })
      .catch(() => {
        if (active) setReadiness({ status: 'error', uploadAvailable: false, limits: null })
      })
    return () => { active = false }
  }, [])

  return readiness
}
