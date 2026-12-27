export function getMediaStorageUiState(storage) {
  const limits = storage?.limits || null
  if (storage?.uploadAvailable !== true) {
    return { status: 'unavailable', uploadAvailable: false, limits }
  }
  if (storage.provider === 'local' && storage.configured) {
    return { status: 'local', uploadAvailable: true, limits }
  }
  if (storage.provider === 'supabase' && storage.configured && storage.persistent) {
    return { status: 'ready', uploadAvailable: true, limits }
  }
  return { status: 'unavailable', uploadAvailable: false, limits }
}
