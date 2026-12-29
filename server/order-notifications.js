import { dispatchOrderEmail } from './order-emails.js'
import { dispatchOrderWhatsAppNotification } from './whatsapp.js'
import { createOrderBrowserNotification } from './notifications.js'

export async function dispatchOrderNotifications(event, options = {}) {
  const [email, whatsapp, browser] = await Promise.all([
    dispatchOrderEmail(event, { ...options.email, beforeSend: options.beforeSideEffect }),
    dispatchOrderWhatsAppNotification(event, { ...options.whatsapp, beforeSend: options.beforeSideEffect }),
    createOrderBrowserNotification(event, { ...options.browser, beforeSideEffect: options.beforeSideEffect }),
  ])
  return { email, whatsapp, browser }
}
