const BRAND = 'UVS Prime'

function value(input, fallback = '') {
  return typeof input === 'string' && input.trim() ? input.trim() : fallback
}

function money(input) {
  const amount = Number(input)
  if (!Number.isFinite(amount)) return 'Not available'
  return `INR ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`
}

function orderNumber(order) {
  return value(order?.orderNumber, 'your order')
}

const templates = {
  order_confirmation(order) {
    return `${BRAND}: Order ${orderNumber(order)} is confirmed. Your total is ${money(order.total)}. Thank you for shopping with us.`
  },
  cod_confirmation(order) {
    return `${BRAND}: Your Cash on Delivery order ${orderNumber(order)} is confirmed. Total due on delivery: ${money(order.total)}.`
  },
  payment_success(order) {
    return `${BRAND}: Payment confirmed for order ${orderNumber(order)}. Order total: ${money(order.total)}. Thank you.`
  },
  payment_failure(order) {
    return `${BRAND}: Payment for order ${orderNumber(order)} was not completed. Please review your order and retry payment from your UVS Prime account if available.`
  },
  shipment(order) {
    const details = [
      value(order.shipmentStatus) && `Status: ${value(order.shipmentStatus)}`,
      value(order.courierName) && `Carrier: ${value(order.courierName)}`,
      value(order.awbCode) && `Tracking number: ${value(order.awbCode)}`,
      /^https:\/\//i.test(value(order.trackingUrl)) && `Track: ${value(order.trackingUrl)}`,
    ].filter(Boolean)
    return `${BRAND}: Order ${orderNumber(order)} shipment update.${details.length ? ` ${details.join(' · ')}` : ''}`
  },
  delivery(order) {
    return `${BRAND}: Order ${orderNumber(order)} has been delivered. We hope you enjoy your purchase.`
  },
  cancellation(order) {
    return `${BRAND}: Order ${orderNumber(order)} is cancelled. Please contact UVS Prime support if you need assistance.`
  },
}

export function buildWhatsAppMessage(event, order) {
  const template = templates[event]
  if (!template) throw new TypeError('Unsupported WhatsApp notification event.')
  return template(order)
}

export const whatsappNotificationEvents = Object.freeze(Object.keys(templates))
