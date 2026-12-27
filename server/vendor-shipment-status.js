export async function synchronizeParentOrderShipmentStatus(tx, orderId) {
  const [shipments, order] = await Promise.all([
    tx.vendorShipment.findMany({
      where: { orderId },
      select: {
        status: true,
        dispatchDate: true,
        deliveredAt: true,
        deliveredAtSource: true,
        deliveryProviderEventId: true,
      },
    }),
    tx.order.findUnique({
      where: { id: orderId },
      select: { id: true, status: true, shippedAt: true, deliveredAt: true },
    }),
  ])
  if (!order || order.status === 'cancelled' || !shipments.length) return null

  const allDelivered = shipments.every((shipment) => shipment.status === 'delivered')
  if (allDelivered) {
    const deliveryTimes = shipments.map((shipment) => shipment.deliveredAt).filter(Boolean)
    if (deliveryTimes.length !== shipments.length) return null
    const deliveredAt = new Date(Math.max(...deliveryTimes.map((value) => new Date(value).getTime())))
    const allProviderVerified = shipments.every((shipment) =>
      shipment.deliveredAtSource === 'SHIPROCKET_WEBHOOK' && Boolean(shipment.deliveryProviderEventId))
    const deliveryProviderEventId = allProviderVerified
      ? shipments[shipments.length - 1].deliveryProviderEventId
      : null
    return tx.order.updateMany({
      where: { id: orderId, status: { not: 'cancelled' } },
      data: {
        status: 'delivered',
        deliveredAt,
        deliveredAtSource: allProviderVerified ? 'SHIPROCKET_WEBHOOK' : 'ADMIN_CONFIRMED',
        deliveryProviderEventId,
      },
    })
  }

  const hasDispatched = shipments.some((shipment) =>
    ['in_transit', 'out_for_delivery', 'delivered'].includes(shipment.status))
  if (!hasDispatched || order.status === 'delivered') return null
  const dispatchTimes = shipments.map((shipment) => shipment.dispatchDate).filter(Boolean)
  const shippedAt = order.shippedAt || (dispatchTimes.length
    ? new Date(Math.min(...dispatchTimes.map((value) => new Date(value).getTime())))
    : null)
  return tx.order.updateMany({
    where: { id: orderId, status: { notIn: ['cancelled', 'delivered'] } },
    data: { status: 'shipped', ...(shippedAt ? { shippedAt } : {}) },
  })
}
