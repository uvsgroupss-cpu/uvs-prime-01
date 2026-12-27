import { localCommands } from './dev-local.js'

const events = new Map([
  ['payment_success_notification', 'payment_success'],
  ['payment_failure_notification', 'payment_failure'],
  ['payment_success_shipment', 'shipment'],
])

export async function reviewPayments(db, eventKey) {
  const jobs = await db.paymentOutboxEvent.findMany({
    where: { status: 'unknown', eventType: { in: [...events.keys()] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      createdAt: true, eventType: true, attemptId: true,
      paymentAttempt: { select: { providerEnvironment: true } },
      order: { select: {
        id: true, paymentStatus: true, shipmentId: true, shipmentStatus: true, awbCode: true,
        vendorOrders: { select: { shipment: { select: { shipmentId: true } } } },
      } },
    },
  })
  const rows = []
  for (const job of jobs) {
    const { order } = job
    const event = events.get(job.eventType)
    const shipments = [order.shipmentId, ...order.vendorOrders.map(v => v.shipment?.shipmentId)].filter(Boolean)
    const vendorOnly = event === 'shipment' && !order.shipmentId
    const claim = !vendorOnly && await db.webhookEvent.count({
      where: { provider: 'customer-email', eventId: eventKey(order, event, job.attemptId) },
    })
    rows.push({
      utc: job.createdAt.toISOString(),
      event,
      environment: job.paymentAttempt.providerEnvironment === 'test' ? 'test' : 'review required',
      payment: order.paymentStatus,
      emailClaim: vendorOnly ? 'unverified' : claim ? 'present' : 'absent',
      shipment: !shipments.length ? 'no ID' : shipments.every(id => id.startsWith('mock_shipment_')) ? 'mock' : 'check courier',
    })
  }
  return rows
}

if (import.meta.main) {
  try {
    localCommands(process.env)
    const { prisma } = await import('../server/db.js')
    try {
      const { orderNotificationEventKey } = await import('../server/order-emails.js')
      const rows = await prisma.$transaction(async db => {
        await db.$executeRaw`SET TRANSACTION READ ONLY`
        return reviewPayments(db, orderNotificationEventKey)
      }, { isolationLevel: 'RepeatableRead' })
      console.table(rows)
      console.log('Unknown outcomes only. Email claims do not confirm delivery. Check provider records before retrying.')
    } finally {
      await prisma.$disconnect()
    }
  } catch {
    console.error('Review unavailable. Check local development settings and database access.')
    process.exitCode = 1
  }
}
