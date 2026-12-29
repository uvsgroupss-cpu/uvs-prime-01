export function createMockBrowserNotificationProvider({ logger = console } = {}) {
  return {
    name: 'mock',
    async send(notification) {
      logger.info('Browser notification simulated; no external push sent.', {
        provider: 'mock',
        notificationId: notification.id,
        type: notification.type,
      })
      return { provider: 'mock', status: 'simulated', channel: 'browser' }
    },
  }
}

export function getBrowserNotificationProvider({ logger = console } = {}) {
  const mode = process.env.BROWSER_NOTIFICATION_MODE?.trim().toLowerCase() || 'mock'
  if (mode !== 'mock') throw new Error('Browser push provider delivery is not enabled in this release.')
  return createMockBrowserNotificationProvider({ logger })
}
