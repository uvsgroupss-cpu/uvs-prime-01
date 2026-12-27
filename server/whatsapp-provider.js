export function maskWhatsAppPhone(phone) {
  const digits = typeof phone === 'string' ? phone.replace(/\D/g, '') : ''
  if (!digits) return 'unavailable'
  return `${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`
}

export function createMockWhatsAppProvider({ logger = console } = {}) {
  return {
    name: 'mock',
    async send({ to, message, event, orderNumber }) {
      logger.info('WhatsApp notification simulated; no external message sent.', {
        provider: 'mock',
        channel: 'whatsapp',
        event,
        orderNumber,
        recipient: maskWhatsAppPhone(to),
        messageLength: message.length,
      })
      return {
        provider: 'mock',
        status: 'simulated',
        channel: 'whatsapp',
        brand: 'UVS Prime',
        to,
        message,
      }
    },
  }
}

export function getWhatsAppProvider({ logger = console } = {}) {
  const mode = process.env.WHATSAPP_MODE?.trim().toLowerCase() || 'mock'
  if (mode !== 'mock') throw new Error('WhatsApp provider delivery is not enabled in this release.')
  return createMockWhatsAppProvider({ logger })
}
