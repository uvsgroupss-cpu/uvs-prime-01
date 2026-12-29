export function getBrowserNotificationPermission(notificationApi = globalThis.Notification) {
  if (!notificationApi || typeof notificationApi.permission !== 'string') return 'unsupported'
  if (['default', 'granted', 'denied'].includes(notificationApi.permission)) return notificationApi.permission
  return 'unsupported'
}

export async function requestBrowserNotificationPermission(notificationApi = globalThis.Notification) {
  const permission = getBrowserNotificationPermission(notificationApi)
  if (permission !== 'default') return permission
  if (typeof notificationApi.requestPermission !== 'function') return 'unsupported'
  return notificationApi.requestPermission()
}
