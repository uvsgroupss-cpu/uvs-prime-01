const SHIPMENT_EVENT_ORDER_STATUS = new Map([
  ['delivered', 'delivered'],
  ['shipment delivered', 'delivered'],
  ['delivered successfully', 'delivered'],
  ['shipped', 'shipped'],
  ['in transit', 'shipped'],
  ['out for delivery', 'shipped'],
  ['picked up', 'shipped'],
  ['pickup generated', 'shipped'],
  ['pickup scheduled', 'shipped'],
])

export function normalizeShipmentStatus(providerStatus) {
  return String(providerStatus || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
}

export function isShipmentCancellationEvent(providerStatus) {
  return ['cancelled', 'canceled', 'shipment cancelled', 'shipment canceled'].includes(normalizeShipmentStatus(providerStatus))
}

export function nextOrderStatusFromShipmentEvent(currentStatus, providerStatus) {
  const normalized = normalizeShipmentStatus(providerStatus)
  const nextStatus = SHIPMENT_EVENT_ORDER_STATUS.get(normalized)
  if (!nextStatus) return null
  if (['delivered', 'cancelled'].includes(currentStatus) && currentStatus !== nextStatus) return null
  return nextStatus
}
